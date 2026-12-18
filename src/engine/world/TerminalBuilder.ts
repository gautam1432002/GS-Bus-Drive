import * as THREE from 'three';
import { RouteCategory, TerminalDef } from '../../types/game';
import { MaterialLibrary } from '../materials/MaterialLibrary';
import { createLabelSprite } from './DistrictBuildings';
import { NODE_MAP, WORLD_NODES } from './WorldGraph';

function buildTerminalDefinitions(): TerminalDef[] {
  const specs: {
    id: string;
    name: string;
    nodeId: string;
    offsetX: number;
    offsetZ: number;
    yaw: number;
    cityBays: number;
    intercityBays: number;
  }[] = [
    {
      id: 'north',
      name: 'North Gateway Terminal',
      nodeId: 'term_north',
      offsetX: 0,
      offsetZ: -52,
      yaw: 0,
      cityBays: 3,
      intercityBays: 2,
    },
    {
      id: 'west',
      name: 'West Metro Hub',
      nodeId: 'term_west',
      offsetX: -52,
      offsetZ: 0,
      yaw: Math.PI / 2,
      cityBays: 3,
      intercityBays: 2,
    },
    {
      id: 'south',
      name: 'South Regional Terminal',
      nodeId: 'term_south',
      offsetX: 0,
      offsetZ: 52,
      yaw: Math.PI,
      cityBays: 3,
      intercityBays: 2,
    },
    {
      id: 'east',
      name: 'East Bypass Terminal',
      nodeId: 'term_east',
      offsetX: 52,
      offsetZ: 0,
      yaw: -Math.PI / 2,
      cityBays: 3,
      intercityBays: 2,
    },
  ];

  return specs.map((sp) => {
    const node = NODE_MAP.get(sp.nodeId)!;
    const cx = node.x + sp.offsetX;
    const cz = node.z + sp.offsetZ;
    const totalBays = sp.cityBays + sp.intercityBays;
    const cosY = Math.cos(sp.yaw);
    const sinY = Math.sin(sp.yaw);

    const toWorld = (lx: number, lz: number): [number, number] => [
      cx + lx * cosY + lz * sinY,
      cz - lx * sinY + lz * cosY,
    ];

    const bayPoses: TerminalDef['bayPoses'] = [];
    for (let i = 0; i < totalBays; i++) {
      const lx = (i - (totalBays - 1) / 2) * 8.5;
      const lz = 6;
      const [wx, wz] = toWorld(lx, lz);
      const category: RouteCategory = i < sp.cityBays ? 'city' : 'intercity';
      bayPoses.push({
        bayIndex: i + 1,
        category,
        x: wx,
        y: node.y,
        z: wz,
        yaw: sp.yaw,
      });
    }

    const loopLocal: [number, number][] = [
      [-16, 26],
      [-24, 6],
      [-18, -14],
      [18, -14],
      [24, 6],
      [16, 26],
    ];
    const loopPoints = loopLocal.map(([lx, lz]) => toWorld(lx, lz));

    return {
      id: sp.id,
      name: sp.name,
      nodeId: sp.nodeId,
      x: cx,
      z: cz,
      yaw: sp.yaw,
      district: node.district,
      cityBays: sp.cityBays,
      intercityBays: sp.intercityBays,
      bayPoses,
      loopPoints,
    };
  });
}

export const TERMINALS: TerminalDef[] = buildTerminalDefinitions();
export const TERMINAL_MAP = new Map<string, TerminalDef>(TERMINALS.map((t) => [t.id, t]));
export const TERMINAL_BY_NODE = new Map<string, TerminalDef>(TERMINALS.map((t) => [t.nodeId, t]));

const BAY_STENCIL_CACHE = new Map<string, THREE.CanvasTexture>();
function getBayStencilTexture(code: string, isCity: boolean): THREE.CanvasTexture {
  const key = `${code}_${isCity}`;
  const existing = BAY_STENCIL_CACHE.get(key);
  if (existing) return existing;

  const cv = document.createElement('canvas');
  cv.width = 256;
  cv.height = 512;
  const ctx = cv.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 512);

  // Angled painted bay border
  ctx.strokeStyle = isCity ? '#38bdf8' : '#fbbf24';
  ctx.lineWidth = 10;
  ctx.setLineDash([28, 16]);
  ctx.strokeRect(16, 16, 224, 480);
  ctx.setLineDash([]);

  ctx.fillStyle = isCity ? 'rgba(14,165,233,0.22)' : 'rgba(245,158,11,0.22)';
  ctx.fillRect(24, 24, 208, 110);

  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 74px Inter, Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(code, 128, 82);

  ctx.fillStyle = isCity ? '#bae6fd' : '#fde68a';
  ctx.font = 'bold 26px Inter, Arial, sans-serif';
  ctx.fillText(isCity ? 'CITY 12M' : 'INTERCITY', 128, 456);

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.userData = { shared: true };
  BAY_STENCIL_CACHE.set(key, tex);
  return tex;
}

const FASCIA_TEX_CACHE = new Map<string, THREE.CanvasTexture>();
function getFasciaTexture(title: string): THREE.CanvasTexture {
  const existing = FASCIA_TEX_CACHE.get(title);
  if (existing) return existing;

  const cv = document.createElement('canvas');
  cv.width = 1024;
  cv.height = 128;
  const ctx = cv.getContext('2d')!;
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, 1024, 128);
  ctx.fillStyle = '#f59e0b';
  ctx.fillRect(0, 0, 1024, 12);
  ctx.fillRect(0, 116, 1024, 12);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 54px Inter, Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(title.toUpperCase(), 512, 66, 960);

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.userData = { shared: true };
  FASCIA_TEX_CACHE.set(title, tex);
  return tex;
}

let DEPARTURE_TOTEM_TEX: THREE.CanvasTexture | null = null;
function getDepartureTotemTexture(): THREE.CanvasTexture {
  if (DEPARTURE_TOTEM_TEX) return DEPARTURE_TOTEM_TEX;
  const cv = document.createElement('canvas');
  cv.width = 256;
  cv.height = 512;
  const ctx = cv.getContext('2d')!;
  ctx.fillStyle = '#060a12';
  ctx.fillRect(0, 0, 256, 512);
  ctx.fillStyle = '#0ea5e9';
  ctx.fillRect(0, 0, 256, 68);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 26px Inter, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('DEPARTURES', 128, 44);

  const rows: [string, string, string][] = [
    ['C1-C3', 'CITY METRO', '#38bdf8'],
    ['C1', 'CENTRAL CLOCK', '#22c55e'],
    ['C2', 'TECH EXPRESS', '#0ea5e9'],
    ['I1-I2', 'INTERCITY', '#fbbf24'],
    ['IC-10', 'GREENVALE', '#c084fc'],
    ['IC-20', 'HILLCREST', '#f472b6'],
  ];
  rows.forEach(([code, dest, col], idx) => {
    const y = 112 + idx * 60;
    ctx.fillStyle = '#111827';
    ctx.fillRect(14, y - 22, 228, 48);
    ctx.fillStyle = col;
    ctx.font = 'bold 20px monospace';
    ctx.textAlign = 'left';
    ctx.fillText(code, 24, y + 6);
    ctx.fillStyle = '#e2e8f0';
    ctx.font = 'bold 17px sans-serif';
    ctx.fillText(dest, 92, y + 6);
  });

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.userData = { shared: true };
  DEPARTURE_TOTEM_TEX = tex;
  return tex;
}

export function buildTerminals(): THREE.Group {
  const group = new THREE.Group();

  const asphaltMat = MaterialLibrary.getRoadMaterial('urban', 3.4, 3);
  asphaltMat.polygonOffset = true;
  asphaltMat.polygonOffsetFactor = -1;
  asphaltMat.polygonOffsetUnits = -1;

  const concreteMat = MaterialLibrary.getConcreteMaterial(3, 2, 0xcfc9bc);
  const concourseMat = MaterialLibrary.getFacadeMaterial('curtainGlass', 0, 4, 2, 0.55);
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x1e2631, roughness: 0.36, metalness: 0.76 });
  const darkSlateMat = new THREE.MeshStandardMaterial({ color: 0x2a313c, roughness: 0.58, metalness: 0.25 });
  const chromeMat = MaterialLibrary.getRimMaterial('chrome');
  const cityAccentMat = new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.32, metalness: 0.45 });
  const icAccentMat = new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.32, metalness: 0.45 });
  const tactileMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.55 });
  const woodMat = new THREE.MeshStandardMaterial({ color: 0x7c5838, roughness: 0.75 });
  const hedgeMat = new THREE.MeshStandardMaterial({ color: 0x356b38, roughness: 0.88 });
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x563d28, roughness: 0.9 });

  const skylightMat = new THREE.MeshPhysicalMaterial({
    color: 0xbae6fd,
    transparent: true,
    opacity: 0.5,
    roughness: 0.08,
    metalness: 0.2,
    clearcoat: 1.0,
    side: THREE.DoubleSide,
  });

  const warmLedMat = new THREE.MeshStandardMaterial({
    color: 0xfff3d0,
    emissive: new THREE.Color(0xffd275),
    emissiveIntensity: 2.2,
    toneMapped: false,
  });

  const floodLedMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    emissive: new THREE.Color(0xe0f2fe),
    emissiveIntensity: 2.8,
    toneMapped: false,
  });

  // Sweeping contoured canopy wave cross-section extruded along X across all bays
  const canopyShape = new THREE.Shape();
  canopyShape.moveTo(-11.5, 5.2);
  canopyShape.quadraticCurveTo(0, 6.4, 9.2, 5.4);
  canopyShape.lineTo(9.2, 5.05);
  canopyShape.quadraticCurveTo(0, 6.0, -11.5, 4.85);
  canopyShape.closePath();

  const canopyGeo = new THREE.ExtrudeGeometry(canopyShape, {
    depth: 52,
    bevelEnabled: true,
    bevelThickness: 0.12,
    bevelSize: 0.1,
    bevelSegments: 2,
  });
  canopyGeo.rotateY(Math.PI / 2);
  canopyGeo.translate(-26, 0, 0);

  for (const term of TERMINALS) {
    const node = WORLD_NODES.find((n) => n.id === term.nodeId)!;
    const tg = new THREE.Group();
    tg.position.set(term.x, node.y, term.z);
    tg.rotation.y = term.yaw;

    // 1. Wide Terminal Paved Apron & Turnaround Loop Deck (top cleanly at +0.01m)
    const apron = new THREE.Mesh(new THREE.BoxGeometry(72, 0.04, 62), asphaltMat);
    apron.position.set(0, -0.01, 5);
    apron.receiveShadow = true;
    tg.add(apron);

    // Painted turnaround guideline & layover parking boxes on far flanks
    const loopStripe = new THREE.Mesh(
      new THREE.RingGeometry(15.5, 16.0, 36, 1, 0, Math.PI),
      new THREE.MeshBasicMaterial({
        color: 0xfbbf24,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -3,
        polygonOffsetUnits: -3,
      })
    );
    loopStripe.rotation.x = -Math.PI / 2;
    loopStripe.position.set(0, 0.045, 14);
    tg.add(loopStripe);

    // Dedicated Bus Layover Parking Stalls (outer left/right corners)
    [-29, 29].forEach((lx) => {
      const boxOutline = new THREE.Mesh(
        new THREE.PlaneGeometry(4.4, 13.5),
        new THREE.MeshBasicMaterial({
          color: 0x334155,
          transparent: true,
          opacity: 0.55,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -2,
          polygonOffsetUnits: -2,
        })
      );
      boxOutline.rotation.x = -Math.PI / 2;
      boxOutline.position.set(lx, 0.035, 15);
      const wheelStop = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.16, 0.28), tactileMat);
      wheelStop.position.set(lx, 0.08, 8.8);
      tg.add(boxOutline, wheelStop);
    });

    // 2. Architectural Glazed Concourse Building + Granite Base Plinth + Interior Lobby Glow
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(50, 0.65, 15), darkSlateMat);
    plinth.position.set(0, 0.32, -16);
    plinth.receiveShadow = true;
    const hall = new THREE.Mesh(new THREE.BoxGeometry(48, 8.0, 13.5), concourseMat);
    hall.position.set(0, 4.6, -16);
    hall.castShadow = true;
    hall.receiveShadow = true;
    const concourseCore = new THREE.Mesh(
      new THREE.BoxGeometry(42, 3.2, 8),
      new THREE.MeshBasicMaterial({ color: 0xffedd5, toneMapped: false })
    );
    concourseCore.position.set(0, 2.2, -16);
    tg.add(plinth, hall, concourseCore);

    // Cantilevered Sweeping Terminal Wave Canopy + Skylight Strip + Linear Underside LEDs
    const mainCanopy = new THREE.Mesh(canopyGeo, steelMat);
    mainCanopy.position.set(0, 0.3, -11.5);
    mainCanopy.castShadow = true;
    tg.add(mainCanopy);

    const skylight = new THREE.Mesh(new THREE.PlaneGeometry(46, 3.6), skylightMat);
    skylight.rotation.x = -Math.PI / 2;
    skylight.position.set(0, 6.45, -10);
    tg.add(skylight);

    // Linear recessed warm LED strips under canopy over platforms & bays
    for (const lz of [-9.5, -5.5, -2.5]) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(46, 0.08, 0.24), warmLedMat);
      strip.position.set(0, 5.25, lz);
      tg.add(strip);
    }

    // Illuminated Rooftop Signage Fascia
    const fascia = new THREE.Mesh(
      new THREE.PlaneGeometry(36, 2.4),
      new THREE.MeshBasicMaterial({ map: getFasciaTexture(term.name), toneMapped: false })
    );
    fascia.position.set(0, 7.6, -8.8);
    const fasciaBack = new THREE.Mesh(new THREE.BoxGeometry(36.4, 2.6, 0.45), steelMat);
    fasciaBack.position.set(0, 7.6, -9.05);
    tg.add(fascia, fasciaBack);

    // Digital Departure-Board Totem beside concourse entrance
    const totemBody = new THREE.Mesh(new THREE.BoxGeometry(2.2, 4.4, 0.42), steelMat);
    totemBody.position.set(-23, 2.35, -6.2);
    const totemFace = new THREE.Mesh(
      new THREE.PlaneGeometry(1.9, 3.8),
      new THREE.MeshBasicMaterial({ map: getDepartureTotemTexture(), toneMapped: false })
    );
    totemFace.position.set(-23, 2.35, -5.97);
    tg.add(totemBody, totemFace);

    // 3. Raised Tactile Boarding Platform, Guardrails & Platform Shelters
    const plat = new THREE.Mesh(new THREE.BoxGeometry(52, 0.16, 7.4), concreteMat);
    plat.position.set(0, 0.08, -5.6);
    plat.receiveShadow = true;
    const tactileStrip = new THREE.Mesh(new THREE.BoxGeometry(52, 0.17, 0.45), tactileMat);
    tactileStrip.position.set(0, 0.085, -2.05);
    tg.add(plat, tactileStrip);

    // Structural V-columns supporting canopy safely ON the boarding island (clear of vehicles)
    for (let cx = -21; cx <= 21; cx += 10.5) {
      const colL = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 5.4, 10), steelMat);
      colL.position.set(cx - 0.55, 2.75, -5.8);
      colL.rotation.z = -0.14;
      colL.castShadow = true;
      const colR = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 5.4, 10), steelMat);
      colR.position.set(cx + 0.55, 2.75, -5.8);
      colR.rotation.z = 0.14;
      colR.castShadow = true;
      tg.add(colL, colR);
    }

    // 4. Numbered Boarding Bays (C1-C3 City vs I1-I2 Intercity) with Painted Stencils & Safety Rails
    const totalBays = term.cityBays + term.intercityBays;
    for (let i = 0; i < totalBays; i++) {
      const bx = (i - (totalBays - 1) / 2) * 8.5;
      const isCity = i < term.cityBays;
      const bayCode = isCity ? `C${i + 1}` : `I${i - term.cityBays + 1}`;

      // Painted Asphalt Stencil directly in bay slot at +0.045m
      const stencil = new THREE.Mesh(
        new THREE.PlaneGeometry(5.6, 11.2),
        new THREE.MeshBasicMaterial({
          map: getBayStencilTexture(bayCode, isCity),
          transparent: true,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -3,
          polygonOffsetUnits: -3,
        })
      );
      stencil.rotation.x = -Math.PI / 2;
      stencil.position.set(bx, 0.045, 5.2);
      tg.add(stencil);

      // Colored Canopy Wing Accent Beam + Bay Totem Sign
      const beam = new THREE.Mesh(
        new THREE.BoxGeometry(7.2, 0.22, 0.55),
        isCity ? cityAccentMat : icAccentMat
      );
      beam.position.set(bx, 5.15, -2.0);
      tg.add(beam);

      // Pedestrian bench & railing between bays
      const bench = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.12, 0.62), woodMat);
      bench.position.set(bx, 0.65, -4.6);
      const rail = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.08, 0.08), chromeMat);
      rail.position.set(bx + 2.1, 1.05, -2.25);
      tg.add(bench, rail);

      const bayTag = createLabelSprite(
        `${bayCode} · ${isCity ? 'CITY' : 'INTERCITY'}`,
        5.5,
        '#ffffff',
        isCity ? '#0369a1' : '#b45309'
      );
      bayTag.position.set(bx, 6.1, -1.8);
      tg.add(bayTag);
    }

    // 5. Entrance / Exit Arch Portals, High-Mast Floodlights & Outer Landscaping
    [-25, 25].forEach((px, idx) => {
      const portalL = new THREE.Mesh(new THREE.BoxGeometry(0.45, 5.4, 0.45), steelMat);
      portalL.position.set(px - 4.2, 2.7, 33);
      const portalR = new THREE.Mesh(new THREE.BoxGeometry(0.45, 5.4, 0.45), steelMat);
      portalR.position.set(px + 4.2, 2.7, 33);
      const topBar = new THREE.Mesh(
        new THREE.BoxGeometry(9.0, 0.65, 0.55),
        idx === 0 ? cityAccentMat : icAccentMat
      );
      topBar.position.set(px, 5.3, 33);
      tg.add(portalL, portalR, topBar);
    });

    // 4 Corner High-Mast Floodlight Towers
    [
      [-33, -22],
      [33, -22],
      [-33, 31],
      [33, 31],
    ].forEach(([fx, fz]) => {
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.28, 12.5, 10), steelMat);
      mast.position.set(fx, 6.25, fz);
      const head = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.5, 0.9), floodLedMat);
      head.position.set(fx * 0.96, 12.3, fz * 0.94);
      head.lookAt(0, 0, 4);
      tg.add(mast, head);
    });

    // Outer wing landscaping (hedges & trees strictly outside 72m apron so 12m buses never clip)
    [-37.5, 37.5].forEach((hx) => {
      const hedge = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.1, 46), hedgeMat);
      hedge.position.set(hx, 0.55, 2);
      tg.add(hedge);
      for (let tz = -18; tz <= 20; tz += 12) {
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.25, 2.8, 8), trunkMat);
        trunk.position.set(hx, 1.4, tz);
        const crown = new THREE.Mesh(new THREE.IcosahedronGeometry(2.2, 1), hedgeMat);
        crown.position.set(hx, 3.9, tz);
        crown.castShadow = true;
        tg.add(trunk, crown);
      }
    });

    const termLabel = createLabelSprite(term.name, 26, '#0f172a', '#ffc20e');
    termLabel.position.set(0, 13.8, -16);
    tg.add(termLabel);

    group.add(tg);
  }

  return group;
}
