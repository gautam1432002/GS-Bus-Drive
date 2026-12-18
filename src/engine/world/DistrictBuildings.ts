import * as THREE from 'three';
import { BuildingTheme, DistrictId, TimeOfDay } from '../../types/game';
import { FacadeStyle } from '../materials/PBRTextureForge';
import { MaterialLibrary } from '../materials/MaterialLibrary';
import { createWaterMaterial, WaterUniforms } from '../shaders/WaterShader';
import { PARK_LAKE_CENTER, Terrain, getRiverCenterX } from './TerrainBuilder';
import { WORLD_EDGES, WORLD_NODES, getEdgeSpline } from './WorldGraph';

const LABEL_TEX_CACHE = new Map<string, THREE.CanvasTexture>();

export function createLabelSprite(
  text: string,
  width: number,
  color = '#ffffff',
  bg = '#0f172a'
): THREE.Sprite {
  const key = `${text}|${color}|${bg}`;
  let tex = LABEL_TEX_CACHE.get(key);
  if (!tex) {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 128;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = bg;
    ctx.beginPath();
    if (ctx.roundRect) {
      ctx.roundRect(6, 10, 500, 108, 48);
    } else {
      ctx.rect(6, 10, 500, 108);
    }
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.45)';
    ctx.lineWidth = 4;
    ctx.stroke();

    ctx.fillStyle = color;
    ctx.font = 'bold 54px Inter, Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 256, 66, 464);

    tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    tex.userData = { shared: true };
    LABEL_TEX_CACHE.set(key, tex);
  }

  const mat = new THREE.SpriteMaterial({
    map: tex,
    depthWrite: false,
    toneMapped: false,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(width, width / 4, 1);
  sprite.userData.baseWidth = width;
  return sprite;
}

function seededRand(seed: number): () => number {
  let s = (seed || 1) % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

export interface DistrictWorldResult {
  group: THREE.Group;
  riverWaterUniforms: WaterUniforms;
  lakeWaterUniforms: WaterUniforms;
}

export function buildDistrictArchitecture(
  theme: BuildingTheme,
  timeOfDay: TimeOfDay
): DistrictWorldResult {
  const group = new THREE.Group();
  const emInt = timeOfDay === 2 ? 1.25 : timeOfDay === 1 ? 0.55 : 0;

  // 1. Flowing Curving River Ribbon + Central Park Lake (Custom GLSL WaterShader)
  const riverWater = createWaterMaterial(1.0);
  const riverSegsZ = 140;
  const riverLenZ = 3400;
  const riverWidth = 56;
  const rPos = new Float32Array((riverSegsZ + 1) * 2 * 3);
  const rUv = new Float32Array((riverSegsZ + 1) * 2 * 2);
  const rIdx: number[] = [];

  for (let i = 0; i <= riverSegsZ; i++) {
    const t = i / riverSegsZ;
    const z = -riverLenZ / 2 + t * riverLenZ;
    const cx = getRiverCenterX(z);
    const b = i * 6;
    rPos[b] = cx - riverWidth * 0.5;
    rPos[b + 1] = -1.6;
    rPos[b + 2] = z;
    rPos[b + 3] = cx + riverWidth * 0.5;
    rPos[b + 4] = -1.6;
    rPos[b + 5] = z;

    const u = i * 4;
    rUv[u] = 0;
    rUv[u + 1] = t * 24;
    rUv[u + 2] = 1;
    rUv[u + 3] = t * 24;

    if (i < riverSegsZ) {
      const v0 = i * 2;
      rIdx.push(v0, v0 + 2, v0 + 1, v0 + 1, v0 + 2, v0 + 3);
    }
  }
  const riverGeo = new THREE.BufferGeometry();
  riverGeo.setAttribute('position', new THREE.BufferAttribute(rPos, 3));
  riverGeo.setAttribute('uv', new THREE.BufferAttribute(rUv, 2));
  riverGeo.setIndex(rIdx);
  riverGeo.computeVertexNormals();
  group.add(new THREE.Mesh(riverGeo, riverWater.material));

  // Central Park Lake
  const lakeWater = createWaterMaterial(0.25);
  const lakeGeo = new THREE.CircleGeometry(1, 36);
  lakeGeo.rotateX(-Math.PI / 2);
  lakeGeo.scale(PARK_LAKE_CENTER.rx * 0.9, 1, PARK_LAKE_CENTER.rz * 0.9);
  const lakeMesh = new THREE.Mesh(lakeGeo, lakeWater.material);
  lakeMesh.position.set(PARK_LAKE_CENTER.x, -1.5, PARK_LAKE_CENTER.z);
  group.add(lakeMesh);

  // Collect road exclusion segments so buildings never clip roads, river, lake, or nodes
  const roadPts: [number, number][] = [];
  for (const edge of WORLD_EDGES) {
    const { samples } = getEdgeSpline(edge.id);
    for (let i = 0; i < samples.length; i += 2) {
      roadPts.push([samples[i].x, samples[i].z]);
    }
  }

  const isClearPlot = (x: number, z: number, radius: number): boolean => {
    // Check river & park lake
    if (Math.abs(x - getRiverCenterX(z)) < 46 + radius) return false;
    if (Math.hypot((x - PARK_LAKE_CENTER.x) / PARK_LAKE_CENTER.rx, (z - PARK_LAKE_CENTER.z) / PARK_LAKE_CENTER.rz) < 1.18) {
      return false;
    }
    // Check nodes (squares, terminals, intersections)
    for (const n of WORLD_NODES) {
      const minD = n.kind === 'square' ? (n.squareRadius || 30) + 18 : n.kind === 'terminal' ? 78 : 26;
      if (Math.hypot(x - n.x, z - n.z) < minD + radius) return false;
    }
    // Check road spline proximity
    for (let i = 0; i < roadPts.length; i++) {
      if (Math.hypot(x - roadPts[i][0], z - roadPts[i][1]) < 17 + radius) return false;
    }
    return true;
  };

  const roofDarkMat = new THREE.MeshStandardMaterial({ color: 0x3b424c, roughness: 0.78 });
  const terracottaMat = new THREE.MeshStandardMaterial({ color: 0x8f4330, roughness: 0.82 });
  const siloMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.45, metalness: 0.6 });
  const awningColors = [0xd9483b, 0x2563eb, 0xd97706, 0x059669];

  const addSteppedBuilding = (
    x: number,
    z: number,
    w: number,
    d: number,
    h: number,
    style: FacadeStyle,
    rotY = 0
  ) => {
    const y = Terrain.getTerrainHeight(x, z);
    const mat = MaterialLibrary.getFacadeMaterial(style, theme, Math.max(1, w / 10), Math.max(1, h / 12), emInt);
    const bGroup = new THREE.Group();
    bGroup.position.set(x, y, z);
    bGroup.rotation.y = rotY;

    const base = new THREE.Mesh(new THREE.BoxGeometry(w, h + 0.4, d), mat);
    base.position.y = h / 2 - 0.2;
    base.castShadow = true;
    base.receiveShadow = true;
    bGroup.add(base);

    // Podium / cornice / stepped setback tower for realistic architectural silhouettes
    const cap = new THREE.Mesh(new THREE.BoxGeometry(w + 0.7, 0.7, d + 0.7), roofDarkMat);
    cap.position.y = h + 0.35;
    bGroup.add(cap);

    if (h > 32) {
      const tier2H = h * 0.42;
      const tier2Mat = MaterialLibrary.getFacadeMaterial(style, theme, Math.max(1, w / 14), Math.max(1, tier2H / 12), emInt);
      const tier2 = new THREE.Mesh(new THREE.BoxGeometry(w * 0.68, tier2H, d * 0.68), tier2Mat);
      tier2.position.y = h + tier2H * 0.5;
      tier2.castShadow = true;
      bGroup.add(tier2);

      const pent = new THREE.Mesh(new THREE.BoxGeometry(w * 0.35, 3.2, d * 0.35), roofDarkMat);
      pent.position.y = h + tier2H + 1.6;
      bGroup.add(pent);

      if (h > 55) {
        const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.35, 11, 8), siloMat);
        spire.position.y = h + tier2H + 8.5;
        bGroup.add(spire);
      }
    }

    group.add(bGroup);
  };

  const addCottage = (x: number, z: number, w: number, h: number, rotY: number) => {
    const y = Terrain.getTerrainHeight(x, z);
    const mat = MaterialLibrary.getFacadeMaterial('residentialPlaster', theme, 2, 1, emInt);
    const cg = new THREE.Group();
    cg.position.set(x, y, z);
    cg.rotation.y = rotY;

    const body = new THREE.Mesh(new THREE.BoxGeometry(w, h + 0.35, w * 0.85), mat);
    body.position.y = h / 2 - 0.15;
    body.castShadow = true;
    body.receiveShadow = true;
    const roof = new THREE.Mesh(new THREE.ConeGeometry(w * 0.8, 3.8, 4), terracottaMat);
    roof.position.y = h + 1.9;
    roof.rotation.y = Math.PI / 4;
    roof.castShadow = true;
    cg.add(body, roof);
    group.add(cg);
  };

  // District Cluster Generators
  const rand = seededRand(4242);

  // A. Financial Downtown (center around Central Clock Plaza)
  for (let i = 0; i < 42; i++) {
    const x = (rand() - 0.5) * 380;
    const z = (rand() - 0.5) * 520;
    const w = 18 + rand() * 14;
    if (!isClearPlot(x, z, w * 0.8)) continue;
    const h = 38 + rand() * 68;
    const style: FacadeStyle = rand() < 0.65 ? 'curtainGlass' : 'precastCommercial';
    addSteppedBuilding(x, z, w, w * (0.8 + rand() * 0.3), h, style, (rand() - 0.5) * 0.3);
  }

  // B. Tech & Innovation Corridor (NE metro around sq_tech)
  for (let i = 0; i < 28; i++) {
    const x = 160 + rand() * 440;
    const z = -500 + rand() * 420;
    const w = 20 + rand() * 14;
    if (!isClearPlot(x, z, w * 0.85)) continue;
    const h = 26 + rand() * 52;
    addSteppedBuilding(x, z, w, w, h, rand() < 0.75 ? 'curtainGlass' : 'civicCladding', rand() * Math.PI);
  }

  // C. Commercial & Old Market (NW-central & South Core)
  for (let i = 0; i < 36; i++) {
    const x = -460 + rand() * 380;
    const z = -420 + rand() * 400;
    const w = 16 + rand() * 12;
    if (!isClearPlot(x, z, w * 0.8)) continue;
    const h = 14 + rand() * 22;
    addSteppedBuilding(x, z, w, w, h, rand() < 0.5 ? 'warmStone' : 'precastCommercial', 0);
    // Storefront awning
    const y = Terrain.getTerrainHeight(x, z);
    const awn = new THREE.Mesh(
      new THREE.BoxGeometry(w * 0.85, 0.9, 2.2),
      new THREE.MeshStandardMaterial({ color: awningColors[i % awningColors.length], roughness: 0.5 })
    );
    awn.position.set(x, y + 3.6, z + w * 0.52);
    group.add(awn);
  }

  // D. Industrial & Logistics Zone (SE metro)
  for (let i = 0; i < 24; i++) {
    const x = 280 + rand() * 390;
    const z = 40 + rand() * 460;
    const w = 24 + rand() * 16;
    if (!isClearPlot(x, z, w * 0.85)) continue;
    const h = 10 + rand() * 9;
    addSteppedBuilding(x, z, w, w * 1.3, h, 'industrialCorrugated', 0);
    if (rand() < 0.45) {
      const y = Terrain.getTerrainHeight(x + w * 0.6, z);
      const silo = new THREE.Mesh(new THREE.CylinderGeometry(3.6, 3.6, 16, 16), siloMat);
      silo.position.set(x + w * 0.62, y + 8, z);
      silo.castShadow = true;
      group.add(silo);
    }
  }

  // E. Urban Residential & Suburban Belt (West & South)
  for (let i = 0; i < 55; i++) {
    const x = -680 + rand() * 560;
    const z = -480 + rand() * 1020;
    const w = 13 + rand() * 8;
    if (!isClearPlot(x, z, w * 0.8)) continue;
    if (rand() < 0.55) {
      addSteppedBuilding(x, z, w, w, 14 + rand() * 16, 'residentialPlaster', (rand() - 0.5) * 0.4);
    } else {
      addCottage(x, z, 11 + rand() * 4, 5.5 + rand() * 2.5, rand() * Math.PI * 2);
    }
  }

  // F. 4 Outlying Towns & Villages (Greenvale, Riverbend, Hillcrest, Meadowbrook) + Rural Highways
  const villageCenters: { id: DistrictId; x: number; z: number; title: string }[] = [
    { id: 'greenvale', x: -1180, z: -980, title: 'Greenvale Village' },
    { id: 'riverbend', x: -1290, z: 260, title: 'Riverbend Town' },
    { id: 'hillcrest', x: 1180, z: -780, title: 'Hillcrest Settlement' },
    { id: 'meadowbrook', x: 1080, z: 980, title: 'Meadowbrook Market' },
  ];

  const woodFenceMat = new THREE.MeshStandardMaterial({ color: 0x7a5634, roughness: 0.88 });
  const hayMat = new THREE.MeshStandardMaterial({ color: 0xd9a74a, roughness: 0.92 });
  const farmCropMats = [
    new THREE.MeshStandardMaterial({ color: 0xb59e4c, roughness: 0.9 }),
    new THREE.MeshStandardMaterial({ color: 0x567d39, roughness: 0.9 }),
    new THREE.MeshStandardMaterial({ color: 0x6e5338, roughness: 0.92 }),
  ];
  const petrolCanopyMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.35, metalness: 0.25 });
  const villageGlowMat = new THREE.MeshStandardMaterial({
    color: 0xfff3c4,
    emissive: new THREE.Color(0xfbbf24),
    emissiveIntensity: timeOfDay === 2 ? 2.2 : timeOfDay === 1 ? 1.4 : 0.3,
    toneMapped: false,
  });
  const signPostMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.45, metalness: 0.65 });
  const milePostMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.6 });
  const hwyBoardMat = new THREE.MeshStandardMaterial({ color: 0x065f46, roughness: 0.45 });

  for (const vc of villageCenters) {
    // 1. Cottages & civic stone halls
    for (let i = 0; i < 20; i++) {
      const ang = (i / 20) * Math.PI * 2 + rand() * 0.25;
      const rad = 28 + rand() * 78;
      const bx = vc.x + Math.cos(ang) * rad;
      const bz = vc.z + Math.sin(ang) * rad;
      if (!isClearPlot(bx, bz, 11)) continue;
      if (i % 5 === 0) {
        addSteppedBuilding(bx, bz, 15, 12, 11, 'warmStone', ang);
      } else {
        addCottage(bx, bz, 10 + rand() * 3.5, 5.2 + rand() * 2.4, ang);
      }
    }

    // 2. Village Market Arcade (4 colorful stalls around plaza)
    for (let m = 0; m < 4; m++) {
      const ang = m * (Math.PI / 2) + 0.35;
      const mx = vc.x + Math.cos(ang) * 23;
      const mz = vc.z + Math.sin(ang) * 23;
      if (!isClearPlot(mx, mz, 5)) continue;
      const my = Terrain.getTerrainHeight(mx, mz);
      const stall = new THREE.Group();
      stall.position.set(mx, my, mz);
      stall.rotation.y = -ang;
      const counter = new THREE.Mesh(new THREE.BoxGeometry(5.2, 1.1, 2.0), woodFenceMat);
      counter.position.y = 0.55;
      const canopy = new THREE.Mesh(
        new THREE.BoxGeometry(5.8, 0.22, 3.0),
        new THREE.MeshStandardMaterial({ color: awningColors[m % awningColors.length], roughness: 0.55 })
      );
      canopy.position.set(0, 2.8, 0);
      canopy.rotation.x = 0.14;
      canopy.castShadow = true;
      stall.add(counter, canopy);
      group.add(stall);
    }

    // 3. Regional Petrol & EV Service Station on outer village edge
    const gsOffsets: [number, number][] = [
      [56, -42],
      [-56, 42],
      [48, 52],
      [-48, -52],
    ];
    for (const [ox, oz] of gsOffsets) {
      const gx = vc.x + ox;
      const gz = vc.z + oz;
      if (!isClearPlot(gx, gz, 13)) continue;
      const gy = Terrain.getTerrainHeight(gx, gz);
      const st = new THREE.Group();
      st.position.set(gx, gy, gz);
      const apron = new THREE.Mesh(new THREE.BoxGeometry(18, 0.14, 13), roofDarkMat);
      apron.position.y = 0.07;
      apron.receiveShadow = true;
      const roof = new THREE.Mesh(new THREE.BoxGeometry(14, 0.75, 8.5), petrolCanopyMat);
      roof.position.set(0, 4.7, 0);
      roof.castShadow = true;
      const kiosk = new THREE.Mesh(new THREE.BoxGeometry(6.5, 3.6, 4.5), siloMat);
      kiosk.position.set(-4.5, 1.8, -3.5);
      kiosk.castShadow = true;
      const pylon = new THREE.Mesh(new THREE.BoxGeometry(1.4, 6.2, 0.6), villageGlowMat);
      pylon.position.set(7.2, 3.1, 4.8);
      st.add(apron, roof, kiosk, pylon);
      [-2.2, 2.2].forEach((px) => {
        const col = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.24, 4.6, 8), signPostMat);
        col.position.set(px, 2.3, 0);
        const pump = new THREE.Mesh(new THREE.BoxGeometry(0.7, 1.5, 0.55), milePostMat);
        pump.position.set(px, 0.85, 1.4);
        st.add(col, pump);
      });
      group.add(st);
      break;
    }

    // 4. Surrounding Farm / Orchard Plots, Rail Fences & Hay Bales
    for (let f = 0; f < 4; f++) {
      const a = (f / 4) * Math.PI * 2 + 0.6;
      const fx = vc.x + Math.cos(a) * 142;
      const fz = vc.z + Math.sin(a) * 142;
      if (!isClearPlot(fx, fz, 28)) continue;
      const fy = Terrain.getTerrainHeight(fx, fz);
      const plot = new THREE.Mesh(new THREE.BoxGeometry(36, 0.25, 26), farmCropMats[f % farmCropMats.length]);
      plot.position.set(fx, fy + 0.08, fz);
      plot.rotation.y = a * 0.5;
      plot.receiveShadow = true;
      const fence = new THREE.Mesh(new THREE.BoxGeometry(36.4, 0.9, 0.22), woodFenceMat);
      fence.position.set(fx, fy + 0.45, fz - 13);
      fence.rotation.y = a * 0.5;
      const bale = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.1, 1.6, 12), hayMat);
      bale.rotation.z = Math.PI / 2;
      bale.position.set(fx + 6, fy + 1.1, fz);
      bale.castShadow = true;
      group.add(plot, fence, bale);
    }

    const y = Terrain.getTerrainHeight(vc.x, vc.z);
    const vLbl = createLabelSprite(vc.title, 22, '#ecfccb', '#14532d');
    vLbl.position.set(vc.x, y + 16, vc.z);
    group.add(vLbl);
  }

  // G. Highway Overhead Gantries & Kilometer Milestones along Regional & Ring Bypass Corridors
  for (const edge of WORLD_EDGES) {
    if (edge.roadClass !== 'rural2' && edge.roadClass !== 'highway4') continue;
    const { samples, length } = getEdgeSpline(edge.id);
    if (samples.length < 6) continue;

    // Milepost markers every ~240m
    for (let s = 140; s < length - 120; s += 240) {
      const idx = Math.min(samples.length - 1, Math.floor((s / length) * (samples.length - 1)));
      const sp = samples[idx];
      const lat = edge.roadClass === 'highway4' ? 11.2 : 5.4;
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.24, 1.05, 0.16), milePostMat);
      post.position.set(sp.x + sp.nx * lat, sp.y + 0.52, sp.z + sp.nz * lat);
      post.rotation.y = Math.atan2(sp.tx, sp.tz);
      group.add(post);
    }

    // Green Highway Directional Portal Sign halfway along rural highways
    if (edge.roadClass === 'rural2') {
      const mid = samples[Math.floor(samples.length * 0.45)];
      const yaw = Math.atan2(mid.tx, mid.tz);
      const portal = new THREE.Group();
      portal.position.set(mid.x, mid.y, mid.z);
      portal.rotation.y = yaw;
      [-5.8, 5.8].forEach((px) => {
        const p = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 6.2, 8), signPostMat);
        p.position.set(px, 3.1, 0);
        portal.add(p);
      });
      const beam = new THREE.Mesh(new THREE.BoxGeometry(12.2, 0.28, 0.28), signPostMat);
      beam.position.set(0, 5.9, 0);
      const board = new THREE.Mesh(new THREE.BoxGeometry(6.8, 1.4, 0.16), hwyBoardMat);
      board.position.set(0, 5.4, 0.18);
      portal.add(beam, board);
      group.add(portal);
    }
  }

  return {
    group,
    riverWaterUniforms: riverWater.uniforms,
    lakeWaterUniforms: lakeWater.uniforms,
  };
}
