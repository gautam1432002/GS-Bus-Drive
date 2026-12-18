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

// Reusable pitched gable roof geometry builder (normalized unit box w=1, h=1, d=1 -> overhang gable)
function createGableRoofGeo(w: number, ridgeH: number, d: number): THREE.ExtrudeGeometry {
  const hw = w * 0.52;
  const s = new THREE.Shape();
  s.moveTo(-hw, 0);
  s.lineTo(hw, 0);
  s.lineTo(0, ridgeH);
  s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, {
    depth: d * 1.04,
    bevelEnabled: false,
  });
  geo.translate(0, 0, -d * 0.52);
  return geo;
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
  const emInt = timeOfDay === 2 ? 2.1 : timeOfDay === 1 ? 1.55 : 0;

  // 1. Flowing Curving River Ribbon + Central Park Lake (Custom GLSL WaterShader)
  const riverWater = createWaterMaterial(1.0);
  const riverSegsZ = 180;
  const riverLenZ = 5200;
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

  const lakeWater = createWaterMaterial(0.25);
  const lakeGeo = new THREE.CircleGeometry(1, 36);
  lakeGeo.rotateX(-Math.PI / 2);
  lakeGeo.scale(PARK_LAKE_CENTER.rx * 0.9, 1, PARK_LAKE_CENTER.rz * 0.9);
  const lakeMesh = new THREE.Mesh(lakeGeo, lakeWater.material);
  lakeMesh.position.set(PARK_LAKE_CENTER.x, -1.5, PARK_LAKE_CENTER.z);
  group.add(lakeMesh);

  // Collect road exclusion segments so buildings & villages never clip roads, river, lake, or nodes
  const roadPts: [number, number][] = [];
  for (const edge of WORLD_EDGES) {
    const { samples } = getEdgeSpline(edge.id);
    for (let i = 0; i < samples.length; i += 2) {
      roadPts.push([samples[i].x, samples[i].z]);
    }
  }

  const placedPlots: { x: number; z: number; r: number }[] = [];
  const isClearPlot = (x: number, z: number, radius: number): boolean => {
    if (Math.abs(x - getRiverCenterX(z)) < 48 + radius) return false;
    if (
      Math.hypot((x - PARK_LAKE_CENTER.x) / PARK_LAKE_CENTER.rx, (z - PARK_LAKE_CENTER.z) / PARK_LAKE_CENTER.rz) <
      1.2
    ) {
      return false;
    }
    for (const n of WORLD_NODES) {
      const minD = n.kind === 'square' ? (n.squareRadius || 30) + 18 : n.kind === 'terminal' ? 82 : 28;
      if (Math.hypot(x - n.x, z - n.z) < minD + radius) return false;
    }
    for (let i = 0; i < roadPts.length; i++) {
      if (Math.hypot(x - roadPts[i][0], z - roadPts[i][1]) < 19 + radius) return false;
    }
    for (let i = 0; i < placedPlots.length; i++) {
      if (Math.hypot(x - placedPlots[i].x, z - placedPlots[i].z) < placedPlots[i].r + radius) return false;
    }
    return true;
  };

  // Shared Architectural Materials
  const plazaStoneMat = MaterialLibrary.getConcreteMaterial(2, 2, 0xc9c3b6);
  const asphaltLotMat = MaterialLibrary.getRoadMaterial('urban', 1.5, 1.5);
  const darkTrimMat = new THREE.MeshStandardMaterial({ color: 0x2b323c, roughness: 0.72, metalness: 0.12 });
  const graniteMat = new THREE.MeshStandardMaterial({ color: 0x474e59, roughness: 0.68 });
  const hedgeMat = new THREE.MeshStandardMaterial({ color: 0x366936, roughness: 0.88 });
  const siloMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.45, metalness: 0.6 });
  const lobbyGlassMat = new THREE.MeshPhysicalMaterial({
    color: 0x163147,
    roughness: 0.08,
    metalness: 0.25,
    clearcoat: 1.0,
    emissive: new THREE.Color(0xffe0a6),
    emissiveIntensity: timeOfDay === 2 ? 0.95 : timeOfDay === 1 ? 0.55 : 0.05,
  });
  const helipadMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.5 });
  const stallStripeMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc });

  // Regional House & Village Materials (varied walls, timber, brick, pitched slate/terracotta/shingle roofs)
  const houseWallMats = [
    new THREE.MeshStandardMaterial({ color: 0xe6dccb, roughness: 0.85 }), // warm cream stucco
    new THREE.MeshStandardMaterial({ color: 0xd9c2a3, roughness: 0.86 }), // sandstone plaster
    new THREE.MeshStandardMaterial({ color: 0xa44a3f, roughness: 0.82 }), // heritage red brick
    new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.8 }), // pale timber siding
    new THREE.MeshStandardMaterial({ color: 0xc4a484, roughness: 0.84 }), // cedar cottage
  ];
  const villageRoofMats = [
    new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.78 }), // charcoal slate
    new THREE.MeshStandardMaterial({ color: 0x8f4330, roughness: 0.82 }), // terracotta tile
    new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.8 }), // dark shingle
    new THREE.MeshStandardMaterial({ color: 0x6b4f35, roughness: 0.84 }), // cedar shake
  ];
  const barnRedMat = new THREE.MeshStandardMaterial({ color: 0x991b1b, roughness: 0.82 });
  const barnTrimMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.75 });
  const stoneWallMat = new THREE.MeshStandardMaterial({ color: 0x8c8578, roughness: 0.9 });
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
  const warmWinMat = new THREE.MeshStandardMaterial({
    color: 0x263547,
    emissive: new THREE.Color(0xffd27a),
    emissiveIntensity: timeOfDay === 2 ? 2.0 : timeOfDay === 1 ? 1.3 : 0.0,
    roughness: 0.15,
    metalness: 0.2,
    toneMapped: false,
  });
  const signPostMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.45, metalness: 0.65 });
  const milePostMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.6 });
  const awningMats = [0xc93b2f, 0x1d4ed8, 0xd97706, 0x059669].map(
    (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.55 })
  );

  const addGroundedUrbanBuilding = (
    x: number,
    z: number,
    w: number,
    d: number,
    h: number,
    style: FacadeStyle,
    rotY = 0,
    withParkingLot = false,
    withAwningIdx = -1
  ) => {
    placedPlots.push({ x, z, r: Math.max(w, d) * 0.65 + 4 });
    const y = Terrain.getTerrainHeight(x, z);
    const mat = MaterialLibrary.getFacadeMaterial(style, theme, Math.max(1, w / 10), Math.max(1, h / 12), emInt);

    const bGroup = new THREE.Group();
    bGroup.position.set(x, y, z);
    bGroup.rotation.y = rotY;

    // 1. Paved Concrete/Stone City-Block Plinth + Landscaped Planters (eliminates buildings sticking out of raw lawn!)
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(w + 7, 0.55, d + 7), plazaStoneMat);
    plinth.position.y = -0.08;
    plinth.receiveShadow = true;
    bGroup.add(plinth);

    for (const sx of [-1, 1]) {
      const planter = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.45, d * 0.35), graniteMat);
      planter.position.set(sx * (w * 0.5 + 2.0), 0.38, d * 0.2);
      const bush = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.75, d * 0.3), hedgeMat);
      bush.position.set(sx * (w * 0.5 + 2.0), 0.85, d * 0.2);
      bGroup.add(planter, bush);
    }

    // Optional adjacent asphalt side parking lot with stall lines
    if (withParkingLot) {
      const lot = new THREE.Mesh(new THREE.BoxGeometry(13, 0.12, d + 3), asphaltLotMat);
      lot.position.set(w * 0.5 + 10.5, 0.05, 0);
      lot.receiveShadow = true;
      bGroup.add(lot);
      for (let sz = -d * 0.35; sz <= d * 0.35; sz += 3.2) {
        const line = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 0.16), stallStripeMat);
        line.rotation.x = -Math.PI / 2;
        line.position.set(w * 0.5 + 11.5, 0.13, sz);
        bGroup.add(line);
      }
    }

    // 2. Ground-Floor Glazed Retail / Lobby Podium + Overhanging Entrance Canopy
    const podiumH = style === 'industrialCorrugated' ? 0 : Math.min(4.6, h * 0.25);
    if (podiumH > 2.2) {
      const lobby = new THREE.Mesh(new THREE.BoxGeometry(w - 0.5, podiumH, d - 0.5), lobbyGlassMat);
      lobby.position.y = podiumH * 0.5 + 0.15;
      bGroup.add(lobby);

      const canopy = new THREE.Mesh(new THREE.BoxGeometry(w * 0.52, 0.28, 3.0), darkTrimMat);
      canopy.position.set(0, podiumH - 0.3, d * 0.5 + 1.1);
      canopy.castShadow = true;
      bGroup.add(canopy);
    }

    if (withAwningIdx >= 0) {
      const awn = new THREE.Mesh(new THREE.BoxGeometry(w * 0.85, 0.75, 2.3), awningMats[withAwningIdx % awningMats.length]);
      awn.position.set(0, 3.5, d * 0.5 + 1.0);
      awn.rotation.x = 0.2;
      bGroup.add(awn);
    }

    // 3. Main Tower Shaft & Cornice Moldings
    const shaftH = h - podiumH;
    const shaft = new THREE.Mesh(new THREE.BoxGeometry(w, shaftH + 0.4, d), mat);
    shaft.position.y = podiumH + shaftH * 0.5;
    shaft.castShadow = true;
    shaft.receiveShadow = true;
    bGroup.add(shaft);

    const cap = new THREE.Mesh(new THREE.BoxGeometry(w + 0.9, 0.75, d + 0.9), darkTrimMat);
    cap.position.y = h + 0.35;
    bGroup.add(cap);

    // 4. Stepped Upper Tiers, Mechanical Penthouses, Water Tanks & Helipads
    if (h > 30) {
      const tier2H = h * 0.4;
      const tier2Mat = MaterialLibrary.getFacadeMaterial(
        style,
        theme,
        Math.max(1, w / 14),
        Math.max(1, tier2H / 12),
        emInt
      );
      const tier2 = new THREE.Mesh(new THREE.BoxGeometry(w * 0.7, tier2H, d * 0.7), tier2Mat);
      tier2.position.y = h + tier2H * 0.5;
      tier2.castShadow = true;
      bGroup.add(tier2);

      const pent = new THREE.Mesh(new THREE.BoxGeometry(w * 0.36, 3.2, d * 0.36), darkTrimMat);
      pent.position.y = h + tier2H + 1.6;
      bGroup.add(pent);

      if (h > 62) {
        const padRing = new THREE.Mesh(new THREE.RingGeometry(w * 0.16, w * 0.21, 20), helipadMat);
        padRing.rotation.x = -Math.PI / 2;
        padRing.position.y = h + tier2H + 3.25;
        bGroup.add(padRing);
        const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.35, 11, 8), siloMat);
        spire.position.set(w * 0.2, h + tier2H + 6.5, 0);
        bGroup.add(spire);
      }
    } else if (style !== 'industrialCorrugated') {
      // Mid-rise rooftop AC chiller & water tank
      const ac = new THREE.Mesh(new THREE.BoxGeometry(w * 0.28, 1.8, d * 0.24), siloMat);
      ac.position.set(-w * 0.16, h + 1.1, 0);
      const tank = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.1, 2.4, 12), woodFenceMat);
      tank.position.set(w * 0.2, h + 1.4, -d * 0.15);
      bGroup.add(ac, tank);
    }

    group.add(bGroup);
  };

  const addRegionalVillageHouse = (
    x: number,
    z: number,
    w: number,
    d: number,
    h: number,
    rotY: number,
    seedIdx: number,
    isShop = false
  ) => {
    placedPlots.push({ x, z, r: Math.max(w, d) * 0.72 + 2 });
    const y = Terrain.getTerrainHeight(x, z);
    const hg = new THREE.Group();
    hg.position.set(x, y, z);
    hg.rotation.y = rotY;

    // Paved yard/foundation pad & front walkway
    const yard = new THREE.Mesh(new THREE.BoxGeometry(w + 4.5, 0.35, d + 5.5), plazaStoneMat);
    yard.position.y = -0.04;
    yard.receiveShadow = true;
    hg.add(yard);

    const wallMat = houseWallMats[seedIdx % houseWallMats.length];
    const roofMat = villageRoofMats[seedIdx % villageRoofMats.length];

    const body = new THREE.Mesh(new THREE.BoxGeometry(w, h + 0.3, d), wallMat);
    body.position.y = h * 0.5;
    body.castShadow = true;
    body.receiveShadow = true;
    hg.add(body);

    // Real Pitched Gable Roof + Chimney
    const roof = new THREE.Mesh(createGableRoofGeo(w, 2.6 + (seedIdx % 3) * 0.4, d), roofMat);
    roof.position.y = h + 0.12;
    roof.castShadow = true;
    hg.add(roof);

    if (!isShop) {
      const chimney = new THREE.Mesh(new THREE.BoxGeometry(0.95, 2.4, 0.95), houseWallMats[2]);
      chimney.position.set(w * 0.28, h + 1.8, -d * 0.18);
      hg.add(chimney);
    }

    // Covered Front Porch or Shop Awning + Glowing Windows
    if (isShop) {
      const shopAwn = new THREE.Mesh(
        new THREE.BoxGeometry(w * 0.92, 0.55, 2.2),
        awningMats[seedIdx % awningMats.length]
      );
      shopAwn.position.set(0, 3.2, d * 0.5 + 1.0);
      shopAwn.rotation.x = 0.22;
      hg.add(shopAwn);
    } else {
      const porchRoof = new THREE.Mesh(new THREE.BoxGeometry(w * 0.64, 0.22, 2.1), roofMat);
      porchRoof.position.set(0, 2.9, d * 0.5 + 1.0);
      porchRoof.rotation.x = 0.15;
      hg.add(porchRoof);
      [-w * 0.26, w * 0.26].forEach((px) => {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.18, 2.8, 0.18), barnTrimMat);
        post.position.set(px, 1.4, d * 0.5 + 1.85);
        hg.add(post);
      });
    }

    // Illuminated windows on front & back walls
    for (const wzSign of [-1, 1]) {
      for (const wx of [-w * 0.28, w * 0.28]) {
        const win = new THREE.Mesh(new THREE.BoxGeometry(1.45, 1.35, 0.12), warmWinMat);
        win.position.set(wx, Math.min(h * 0.55, 2.8), wzSign * (d * 0.5 + 0.02));
        hg.add(win);
      }
    }

    group.add(hg);
  };

  const rand = seededRand(4242);

  // A. Financial Downtown
  for (let i = 0; i < 42; i++) {
    const x = (rand() - 0.5) * 380;
    const z = (rand() - 0.5) * 520;
    const w = 18 + rand() * 14;
    if (!isClearPlot(x, z, w * 0.88)) continue;
    const h = 38 + rand() * 68;
    const style: FacadeStyle = rand() < 0.65 ? 'curtainGlass' : 'precastCommercial';
    addGroundedUrbanBuilding(x, z, w, w * (0.8 + rand() * 0.3), h, style, (rand() - 0.5) * 0.25, i % 4 === 0);
  }

  // B. Tech & Innovation Corridor
  for (let i = 0; i < 28; i++) {
    const x = 160 + rand() * 440;
    const z = -500 + rand() * 420;
    const w = 20 + rand() * 14;
    if (!isClearPlot(x, z, w * 0.92)) continue;
    const h = 26 + rand() * 52;
    addGroundedUrbanBuilding(
      x,
      z,
      w,
      w,
      h,
      rand() < 0.75 ? 'curtainGlass' : 'civicCladding',
      (rand() - 0.5) * 0.4,
      i % 3 === 0
    );
  }

  // C. Commercial & Old Market
  for (let i = 0; i < 36; i++) {
    const x = -460 + rand() * 380;
    const z = -420 + rand() * 400;
    const w = 16 + rand() * 12;
    if (!isClearPlot(x, z, w * 0.88)) continue;
    const h = 14 + rand() * 22;
    addGroundedUrbanBuilding(
      x,
      z,
      w,
      w,
      h,
      rand() < 0.5 ? 'warmStone' : 'precastCommercial',
      0,
      i % 3 === 0,
      i
    );
  }

  // D. Industrial & Logistics Zone
  for (let i = 0; i < 24; i++) {
    const x = 280 + rand() * 390;
    const z = 40 + rand() * 460;
    const w = 24 + rand() * 16;
    if (!isClearPlot(x, z, w * 0.95)) continue;
    const h = 10 + rand() * 9;
    addGroundedUrbanBuilding(x, z, w, w * 1.3, h, 'industrialCorrugated', 0, true);
    if (rand() < 0.45) {
      const y = Terrain.getTerrainHeight(x + w * 0.6, z);
      const silo = new THREE.Mesh(new THREE.CylinderGeometry(3.6, 3.6, 16, 16), siloMat);
      silo.position.set(x + w * 0.62, y + 8, z);
      silo.castShadow = true;
      group.add(silo);
    }
  }

  // E. Urban Residential & Suburban Belt
  for (let i = 0; i < 55; i++) {
    const x = -680 + rand() * 560;
    const z = -480 + rand() * 1020;
    const w = 13 + rand() * 8;
    if (!isClearPlot(x, z, w * 0.88)) continue;
    if (rand() < 0.52) {
      addGroundedUrbanBuilding(x, z, w, w, 14 + rand() * 16, 'residentialPlaster', (rand() - 0.5) * 0.35, i % 4 === 0);
    } else {
      addRegionalVillageHouse(x, z, 10 + rand() * 3, 8.5 + rand() * 2.5, 5.2 + rand() * 2, rand() * Math.PI * 2, i);
    }
  }

  // F. 6 Authentic Outlying Towns & Villages across the 5.4 km Open World
  const villageCenters: { id: DistrictId; x: number; z: number; title: string }[] = [
    { id: 'greenvale', x: -1580, z: -1380, title: 'Greenvale Village' },
    { id: 'riverbend', x: -1740, z: 320, title: 'Riverbend Town' },
    { id: 'hillcrest', x: 1560, z: -1120, title: 'Hillcrest Settlement' },
    { id: 'meadowbrook', x: 1480, z: 1340, title: 'Meadowbrook Market' },
    { id: 'pinecrest', x: -360, z: -1720, title: 'Pinecrest Hollow' },
    { id: 'oakridge', x: 340, z: 1700, title: 'Oakridge Crossing' },
  ];

  for (const vc of villageCenters) {
    const vy = Terrain.getTerrainHeight(vc.x, vc.z);

    // 1. Paved Village Main Street Square & Sidewalk Ring
    const mainPlaza = new THREE.Mesh(new THREE.CylinderGeometry(34, 35, 0.25, 32), plazaStoneMat);
    mainPlaza.position.set(vc.x, vy - 0.04, vc.z);
    mainPlaza.receiveShadow = true;
    group.add(mainPlaza);

    // 2. Varied Regional Homes, Corner Shops & Brick Town Hall
    for (let i = 0; i < 20; i++) {
      const ang = (i / 20) * Math.PI * 2 + rand() * 0.25;
      const rad = 34 + rand() * 72;
      const bx = vc.x + Math.cos(ang) * rad;
      const bz = vc.z + Math.sin(ang) * rad;
      if (!isClearPlot(bx, bz, 12)) continue;

      if (i === 0) {
        // Brick Town Hall / Civic Center facing plaza
        addGroundedUrbanBuilding(bx, bz, 16, 12, 10.5, 'warmStone', -ang + Math.PI / 2, true);
      } else {
        addRegionalVillageHouse(
          bx,
          bz,
          9.5 + rand() * 3.2,
          7.5 + rand() * 2.5,
          4.8 + rand() * 2.4,
          -ang + Math.PI * 0.5,
          i,
          i % 4 === 1
        );
      }
    }

    // 3. Village Market Arcade (4 colorful stalls on the paved plaza)
    for (let m = 0; m < 4; m++) {
      const ang = m * (Math.PI / 2) + 0.35;
      const mx = vc.x + Math.cos(ang) * 22;
      const mz = vc.z + Math.sin(ang) * 22;
      if (!isClearPlot(mx, mz, 5)) continue;
      const my = Terrain.getTerrainHeight(mx, mz);
      const stall = new THREE.Group();
      stall.position.set(mx, my, mz);
      stall.rotation.y = -ang;
      const counter = new THREE.Mesh(new THREE.BoxGeometry(5.2, 1.1, 2.0), woodFenceMat);
      counter.position.y = 0.55;
      const canopy = new THREE.Mesh(
        new THREE.BoxGeometry(5.8, 0.22, 3.0),
        awningMats[m % awningMats.length]
      );
      canopy.position.set(0, 2.8, 0);
      canopy.rotation.x = 0.14;
      canopy.castShadow = true;
      stall.add(counter, canopy);
      group.add(stall);
    }

    // 4. Regional Petrol & EV Service Station on outer town approach
    const gsOffsets: [number, number][] = [
      [58, -44],
      [-58, 44],
      [50, 54],
      [-50, -54],
    ];
    for (const [ox, oz] of gsOffsets) {
      const gx = vc.x + ox;
      const gz = vc.z + oz;
      if (!isClearPlot(gx, gz, 14)) continue;
      const gy = Terrain.getTerrainHeight(gx, gz);
      const st = new THREE.Group();
      st.position.set(gx, gy, gz);
      const apron = new THREE.Mesh(new THREE.BoxGeometry(19, 0.14, 14), asphaltLotMat);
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

    // 5. Countryside Farm Barns, Crop Plots, Stone Boundary Walls & Hay Bales
    for (let f = 0; f < 4; f++) {
      const a = (f / 4) * Math.PI * 2 + 0.6;
      const fx = vc.x + Math.cos(a) * 144;
      const fz = vc.z + Math.sin(a) * 144;
      if (!isClearPlot(fx, fz, 28)) continue;
      const fy = Terrain.getTerrainHeight(fx, fz);

      const fg = new THREE.Group();
      fg.position.set(fx, fy, fz);
      fg.rotation.y = a * 0.5;

      const plot = new THREE.Mesh(new THREE.BoxGeometry(36, 0.28, 26), farmCropMats[f % farmCropMats.length]);
      plot.position.y = 0.06;
      plot.receiveShadow = true;
      const stoneWall = new THREE.Mesh(new THREE.BoxGeometry(36.6, 0.85, 0.45), stoneWallMat);
      stoneWall.position.set(0, 0.42, -13);
      const bale = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.1, 1.6, 12), hayMat);
      bale.rotation.z = Math.PI / 2;
      bale.position.set(6, 1.1, 0);
      bale.castShadow = true;
      fg.add(plot, stoneWall, bale);

      // Red Wooden Barn + Pitched Roof on 2 of the 4 farm plots per village
      if (f % 2 === 0) {
        const barnBody = new THREE.Mesh(new THREE.BoxGeometry(10, 4.8, 13), barnRedMat);
        barnBody.position.set(-10, 2.4, -4);
        barnBody.castShadow = true;
        const barnRoof = new THREE.Mesh(createGableRoofGeo(10.5, 3.2, 13), villageRoofMats[0]);
        barnRoof.position.set(-10, 4.8, -4);
        barnRoof.castShadow = true;
        fg.add(barnBody, barnRoof);
      }

      group.add(fg);
    }

    const vLbl = createLabelSprite(vc.title, 22, '#ecfccb', '#14532d');
    vLbl.position.set(vc.x, vy + 16, vc.z);
    group.add(vLbl);
  }

  return {
    group,
    riverWaterUniforms: riverWater.uniforms,
    lakeWaterUniforms: lakeWater.uniforms,
  };
}
