import * as THREE from 'three';
import { BuildingTheme } from '../../types/game';

export type FacadeStyle =
  | 'curtainGlass'
  | 'warmStone'
  | 'precastCommercial'
  | 'residentialPlaster'
  | 'industrialCorrugated'
  | 'civicCladding';

export interface PBRTextureSet {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  emissiveMap?: THREE.CanvasTexture;
}

const CACHE = new Map<string, PBRTextureSet>();
const SINGLE_TEX_CACHE = new Map<string, THREE.CanvasTexture>();

function makeSeededRand(seed: number): () => number {
  let s = (seed || 1) % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function finalizeTex(
  canvas: HTMLCanvasElement,
  isAlbedo: boolean,
  repeatX = 1,
  repeatY = 1
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 8;
  tex.colorSpace = isAlbedo ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.userData = { shared: true };
  return tex;
}

export function getAsphaltTextures(variant: 'urban' | 'highway'): PBRTextureSet {
  const key = `asphalt_${variant}`;
  const existing = CACHE.get(key);
  if (existing) return existing;

  const size = 512;
  const rand = makeSeededRand(variant === 'urban' ? 101 : 202);

  const albedo = document.createElement('canvas');
  const bump = document.createElement('canvas');
  const rough = document.createElement('canvas');
  albedo.width = bump.width = rough.width = size;
  albedo.height = bump.height = rough.height = size;

  const aCtx = albedo.getContext('2d')!;
  const bCtx = bump.getContext('2d')!;
  const rCtx = rough.getContext('2d')!;

  const baseTone = variant === 'urban' ? 42 : 36;
  aCtx.fillStyle = `rgb(${baseTone},${baseTone + 2},${baseTone + 6})`;
  aCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = 'rgb(128,128,128)';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = 'rgb(228,228,228)'; // ~0.89 roughness base
  rCtx.fillRect(0, 0, size, size);

  // Subtle dual tire-wear tracks (normalized across U)
  for (const cx of [size * 0.28, size * 0.72]) {
    const gradA = aCtx.createLinearGradient(cx - 56, 0, cx + 56, 0);
    gradA.addColorStop(0, 'rgba(0,0,0,0)');
    gradA.addColorStop(0.5, 'rgba(14,16,20,0.34)');
    gradA.addColorStop(1, 'rgba(0,0,0,0)');
    aCtx.fillStyle = gradA;
    aCtx.fillRect(cx - 56, 0, 112, size);

    const gradR = rCtx.createLinearGradient(cx - 56, 0, cx + 56, 0);
    gradR.addColorStop(0, 'rgba(190,190,190,0)');
    gradR.addColorStop(0.5, 'rgba(166,166,166,0.68)'); // slightly polished tire path
    gradR.addColorStop(1, 'rgba(190,190,190,0)');
    rCtx.fillStyle = gradR;
    rCtx.fillRect(cx - 56, 0, 112, size);
  }

  // Fine mineral aggregate grain (soft non-moire amplitude)
  for (let i = 0; i < 14000; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const s = 1.6 + rand() * 2.2;
    const delta = Math.floor((rand() - 0.5) * 18);
    const v = Math.max(22, Math.min(72, baseTone + delta));
    aCtx.fillStyle = `rgb(${v},${v + 1},${v + 3})`;
    aCtx.fillRect(x, y, s, s);

    const bv = 112 + Math.floor(rand() * 34);
    bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
    bCtx.fillRect(x, y, s, s);
  }

  // Soft tar expansion seams (anti-moire width)
  aCtx.strokeStyle = 'rgba(16,18,22,0.28)';
  aCtx.lineWidth = 3.5;
  for (let s = 0; s < 3; s++) {
    const y0 = rand() * size;
    aCtx.beginPath();
    aCtx.moveTo(0, y0);
    aCtx.bezierCurveTo(size * 0.33, y0 + (rand() - 0.5) * 16, size * 0.66, y0 + (rand() - 0.5) * 16, size, y0);
    aCtx.stroke();
  }

  const set: PBRTextureSet = {
    map: finalizeTex(albedo, true),
    bumpMap: finalizeTex(bump, false),
    roughnessMap: finalizeTex(rough, false),
  };
  CACHE.set(key, set);
  return set;
}

export function getConcreteTextures(): PBRTextureSet {
  const key = 'concrete_paving';
  const existing = CACHE.get(key);
  if (existing) return existing;

  const size = 512;
  const rand = makeSeededRand(303);

  const albedo = document.createElement('canvas');
  const bump = document.createElement('canvas');
  const rough = document.createElement('canvas');
  albedo.width = bump.width = rough.width = size;
  albedo.height = bump.height = rough.height = size;

  const aCtx = albedo.getContext('2d')!;
  const bCtx = bump.getContext('2d')!;
  const rCtx = rough.getContext('2d')!;

  aCtx.fillStyle = '#c4bdb0';
  aCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = 'rgb(138,138,138)';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = 'rgb(220,220,220)';
  rCtx.fillRect(0, 0, size, size);

  // Warm cast slab grid (wider slabs to avoid distance shimmering)
  const step = 128;
  for (let gx = 0; gx < size; gx += step) {
    for (let gy = 0; gy < size; gy += step) {
      const shade = Math.floor((rand() - 0.5) * 10);
      aCtx.fillStyle = `rgb(${196 + shade},${190 + shade},${178 + shade})`;
      aCtx.fillRect(gx + 2, gy + 2, step - 4, step - 4);
    }
  }

  aCtx.strokeStyle = 'rgba(116,110,100,0.34)';
  bCtx.strokeStyle = 'rgb(88,88,88)';
  aCtx.lineWidth = 3;
  bCtx.lineWidth = 3;
  for (let i = 0; i <= size; i += step) {
    aCtx.beginPath();
    aCtx.moveTo(i, 0);
    aCtx.lineTo(i, size);
    aCtx.moveTo(0, i);
    aCtx.lineTo(size, i);
    aCtx.stroke();

    bCtx.beginPath();
    bCtx.moveTo(i, 0);
    bCtx.lineTo(i, size);
    bCtx.moveTo(0, i);
    bCtx.lineTo(size, i);
    bCtx.stroke();
  }

  // Surface speckle
  for (let i = 0; i < 9000; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const v = 165 + Math.floor(rand() * 40);
    aCtx.fillStyle = `rgba(${v},${v - 3},${v - 8},0.28)`;
    aCtx.fillRect(x, y, 2, 2);
  }

  const set: PBRTextureSet = {
    map: finalizeTex(albedo, true),
    bumpMap: finalizeTex(bump, false),
    roughnessMap: finalizeTex(rough, false),
  };
  CACHE.set(key, set);
  return set;
}

export function getFacadeTextures(style: FacadeStyle, theme: BuildingTheme): PBRTextureSet {
  const key = `facade_${style}_${theme}`;
  const existing = CACHE.get(key);
  if (existing) return existing;

  const size = 512;
  const rand = makeSeededRand(style.length * 97 + theme * 31);

  const albedo = document.createElement('canvas');
  const bump = document.createElement('canvas');
  const rough = document.createElement('canvas');
  const emissive = document.createElement('canvas');
  albedo.width = bump.width = rough.width = emissive.width = size;
  albedo.height = bump.height = rough.height = emissive.height = size;

  const aCtx = albedo.getContext('2d')!;
  const bCtx = bump.getContext('2d')!;
  const rCtx = rough.getContext('2d')!;
  const eCtx = emissive.getContext('2d')!;

  const themePalettes: Record<BuildingTheme, Record<FacadeStyle, { wall: string; mullion: string; glass: string }>> = {
    0: {
      curtainGlass: { wall: '#283848', mullion: '#1e293b', glass: '#4e7999' },
      warmStone: { wall: '#b8a590', mullion: '#6f6254', glass: '#364b5c' },
      precastCommercial: { wall: '#9ea8b2', mullion: '#5e6873', glass: '#3b5870' },
      residentialPlaster: { wall: '#d6cfc2', mullion: '#7a746c', glass: '#3a4e5e' },
      industrialCorrugated: { wall: '#5c646d', mullion: '#3a4149', glass: '#3e5363' },
      civicCladding: { wall: '#cbd5e1', mullion: '#64748b', glass: '#477696' },
    },
    1: {
      curtainGlass: { wall: '#465462', mullion: '#2c3540', glass: '#587b91' },
      warmStone: { wall: '#c78c68', mullion: '#7c4e36', glass: '#3e4c59' },
      precastCommercial: { wall: '#d9c3a5', mullion: '#8f795f', glass: '#45596b' },
      residentialPlaster: { wall: '#e8d9c0', mullion: '#8c765c', glass: '#42525e' },
      industrialCorrugated: { wall: '#73655c', mullion: '#473e38', glass: '#475561' },
      civicCladding: { wall: '#dfd3c3', mullion: '#827362', glass: '#4b6b82' },
    },
    2: {
      curtainGlass: { wall: '#1e3a52', mullion: '#16283a', glass: '#6fa4cc' },
      warmStone: { wall: '#8ea8bd', mullion: '#4a647a', glass: '#5280a3' },
      precastCommercial: { wall: '#a8c2d9', mullion: '#56728c', glass: '#6091b8' },
      residentialPlaster: { wall: '#cddde8', mullion: '#6c8599', glass: '#547f9e' },
      industrialCorrugated: { wall: '#4c6073', mullion: '#2f3f4f', glass: '#4e7594' },
      civicCladding: { wall: '#dbeafe', mullion: '#64748b', glass: '#679ec9' },
    },
  };

  const pal = themePalettes[theme][style];
  aCtx.fillStyle = pal.wall;
  aCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = 'rgb(155,155,155)';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = style === 'curtainGlass' ? 'rgb(95,95,95)' : 'rgb(205,205,205)';
  rCtx.fillRect(0, 0, size, size);
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, size, size);

  if (style === 'industrialCorrugated') {
    // Vertical corrugated ribbing + clerestory windows
    for (let x = 0; x < size; x += 12) {
      aCtx.fillStyle = x % 24 === 0 ? 'rgba(0,0,0,0.16)' : 'rgba(255,255,255,0.08)';
      aCtx.fillRect(x, 0, 6, size);
      bCtx.fillStyle = x % 24 === 0 ? 'rgb(95,95,95)' : 'rgb(190,190,190)';
      bCtx.fillRect(x, 0, 6, size);
    }
    for (let row = 0; row < 4; row++) {
      const y = 32 + row * 128;
      for (let col = 0; col < 6; col++) {
        const x = 20 + col * 82;
        aCtx.fillStyle = pal.glass;
        aCtx.fillRect(x, y, 56, 28);
        rCtx.fillStyle = 'rgb(45,45,45)';
        rCtx.fillRect(x, y, 56, 28);
        if (rand() < 0.55) {
          eCtx.fillStyle = rand() < 0.5 ? '#ffd48a' : '#bfe3ff';
          eCtx.fillRect(x + 2, y + 2, 52, 24);
        }
      }
    }
  } else {
    const cols = style === 'curtainGlass' ? 8 : 6;
    const rows = 8;
    const cw = size / cols;
    const rh = size / rows;
    const padX = style === 'curtainGlass' ? 4 : 10;
    const padY = style === 'curtainGlass' ? 5 : 11;

    for (let r = 0; r < rows; r++) {
      // Spandrel floor slab band
      aCtx.fillStyle = pal.mullion;
      aCtx.fillRect(0, r * rh, size, padY - 1);

      for (let c = 0; c < cols; c++) {
        const wx = c * cw + padX;
        const wy = r * rh + padY;
        const ww = cw - padX * 2;
        const wh = rh - padY * 1.8;

        // Subtle interior curtain / blind tone variation
        const tint = Math.floor((rand() - 0.5) * 24);
        aCtx.fillStyle = pal.glass;
        aCtx.fillRect(wx, wy, ww, wh);
        if (tint !== 0) {
          aCtx.fillStyle = tint > 0 ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.12)';
          aCtx.fillRect(wx, wy, ww, wh);
        }

        // Recessed window bump & low roughness (glossy glass!)
        bCtx.fillStyle = 'rgb(88,88,88)';
        bCtx.fillRect(wx, wy, ww, wh);
        rCtx.fillStyle = 'rgb(32,32,32)';
        rCtx.fillRect(wx, wy, ww, wh);

        // Varied warm/cool emissive night window mask
        if (rand() < 0.52) {
          const glowRoll = rand();
          eCtx.fillStyle =
            glowRoll < 0.62 ? '#ffcf75' : glowRoll < 0.86 ? '#ffe6ad' : '#9ed8ff';
          eCtx.fillRect(wx + 2, wy + 2, ww - 4, wh - 4);
        }
      }
    }
  }

  const set: PBRTextureSet = {
    map: finalizeTex(albedo, true),
    bumpMap: finalizeTex(bump, false),
    roughnessMap: finalizeTex(rough, false),
    emissiveMap: finalizeTex(emissive, true),
  };
  CACHE.set(key, set);
  return set;
}

export function getTerrainDetailTexture(): THREE.CanvasTexture {
  const key = 'terrain_detail';
  const existing = SINGLE_TEX_CACHE.get(key);
  if (existing) return existing;

  const size = 512;
  const rand = makeSeededRand(707);
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const ctx = cv.getContext('2d')!;

  ctx.fillStyle = '#9db48c';
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 16000; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 2 + rand() * 3.5;
    const roll = rand();
    ctx.fillStyle =
      roll < 0.45
        ? 'rgba(84,116,70,0.28)'
        : roll < 0.8
        ? 'rgba(146,168,118,0.24)'
        : 'rgba(118,108,86,0.22)';
    ctx.fillRect(x, y, r, r);
  }

  const tex = finalizeTex(cv, true, 48, 48);
  SINGLE_TEX_CACHE.set(key, tex);
  return tex;
}

export function getContactShadowTexture(): THREE.CanvasTexture {
  const key = 'contact_ao';
  const existing = SINGLE_TEX_CACHE.get(key);
  if (existing) return existing;

  const size = 128;
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const ctx = cv.getContext('2d')!;

  const grad = ctx.createRadialGradient(size / 2, size / 2, size * 0.1, size / 2, size / 2, size * 0.5);
  grad.addColorStop(0, 'rgba(0,0,0,0.72)');
  grad.addColorStop(0.55, 'rgba(0,0,0,0.42)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(cv);
  tex.userData = { shared: true };
  SINGLE_TEX_CACHE.set(key, tex);
  return tex;
}

export function getBusBayMarkingTexture(): THREE.CanvasTexture {
  const key = 'bus_bay_stencil_mutcd';
  const existing = SINGLE_TEX_CACHE.get(key);
  if (existing) return existing;

  const cv = document.createElement('canvas');
  cv.width = 512;
  cv.height = 128;
  const ctx = cv.getContext('2d')!;

  ctx.clearRect(0, 0, cv.width, cv.height);

  // Diagonal hatched yellow bay warning zone strips on entry/exit ends
  ctx.strokeStyle = 'rgba(250, 204, 21, 0.85)';
  ctx.lineWidth = 7;
  for (let x = -40; x < 110; x += 24) {
    ctx.beginPath();
    ctx.moveTo(x, 12);
    ctx.lineTo(x + 36, 116);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(cv.width - 110 + x + 40, 12);
    ctx.lineTo(cv.width - 110 + x + 76, 116);
    ctx.stroke();
  }

  // Outer dashed white/yellow MUTCD transit lane boundary
  ctx.strokeStyle = 'rgba(248, 250, 252, 0.92)';
  ctx.lineWidth = 5;
  ctx.setLineDash([22, 14]);
  ctx.strokeRect(8, 10, cv.width - 16, cv.height - 20);
  ctx.setLineDash([]);

  // Crisp American "BUS ONLY" legend
  ctx.fillStyle = 'rgba(255, 255, 255, 0.95)';
  ctx.font = 'bold 52px Inter, Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('BUS ONLY', cv.width / 2, cv.height / 2 + 2);

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.userData = { shared: true };
  SINGLE_TEX_CACHE.set(key, tex);
  return tex;
}
