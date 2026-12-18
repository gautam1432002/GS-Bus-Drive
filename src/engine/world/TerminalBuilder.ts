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
      name: 'North Gateway Transit Center',
      nodeId: 'term_north',
      offsetX: 0,
      offsetZ: -68,
      yaw: 0,
      cityBays: 4,
      intercityBays: 3,
    },
    {
      id: 'west',
      name: 'West Metro Transit Hub',
      nodeId: 'term_west',
      offsetX: -68,
      offsetZ: 0,
      yaw: Math.PI / 2,
      cityBays: 4,
      intercityBays: 3,
    },
    {
      id: 'south',
      name: 'South Regional Transit Center',
      nodeId: 'term_south',
      offsetX: 0,
      offsetZ: 68,
      yaw: Math.PI,
      cityBays: 4,
      intercityBays: 3,
    },
    {
      id: 'east',
      name: 'East Bypass Transit Hub',
      nodeId: 'term_east',
      offsetX: 68,
      offsetZ: 0,
      yaw: -Math.PI / 2,
      cityBays: 4,
      intercityBays: 3,
    },
  ];

  return specs.map((sp) => {
    const node = NODE_MAP.get(sp.nodeId)!;
    const cx = node.x + sp.offsetX;
    const cz = node.z + sp.offsetZ;
    const cosY = Math.cos(sp.yaw);
    const sinY = Math.sin(sp.yaw);

    const toWorld = (lx: number, lz: number): [number, number] => [
      cx + lx * cosY + lz * sinY,
      cz - lx * sinY + lz * cosY,
    ];

    // Enlarged American Transit Center Bays:
    // City Wing (C1-C4) alongside main concourse platform (lz = -3.8)
    // Intercity Wing (I1-I3) alongside covered central island platform (lz = +14.5)
    const baySpecs: { lx: number; lz: number; category: RouteCategory }[] = [
      { lx: 27, lz: -3.8, category: 'city' },
      { lx: 9, lz: -3.8, category: 'city' },
      { lx: -9, lz: -3.8, category: 'city' },
      { lx: -27, lz: -3.8, category: 'city' },
      { lx: 22, lz: 14.5, category: 'intercity' },
      { lx: 0, lz: 14.5, category: 'intercity' },
      { lx: -22, lz: 14.5, category: 'intercity' },
    ];

    const bayPoses: TerminalDef['bayPoses'] = baySpecs.map((b, i) => {
      const [wx, wz] = toWorld(b.lx, b.lz);
      return {
        bayIndex: i + 1,
        category: b.category,
        x: wx,
        y: node.y,
        z: wz,
        yaw: sp.yaw + Math.PI / 2,
      };
    });

    const loopLocal: [number, number][] = [
      [10, 62],
      [38, 38],
      [42, 10],
      [34, -3.8],
      [-34, -3.8],
      [-42, 10],
      [-38, 38],
      [-10, 62],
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
  const key = `${code}_${isCity}_us_v2`;
  const existing = BAY_STENCIL_CACHE.get(key);
  if (existing) return existing;

  const cv = document.createElement('canvas');
  cv.width = 512;
  cv.height = 256;
  const ctx = cv.getContext('2d')!;
  ctx.clearRect(0, 0, 512, 256);

  ctx.strokeStyle = isCity ? '#38bdf8' : '#fbbf24';
  ctx.lineWidth = 10;
  ctx.setLineDash([28, 16]);
  ctx.strokeRect(14, 14, 484, 228);
  ctx.setLineDash([]);

  ctx.fillStyle = isCity ? 'rgba(14,165,233,0.22)' : 'rgba(245,158,11,0.22)';
  ctx.fillRect(22, 22, 468, 212);

  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 84px Inter, Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(code, 256, 108);

  ctx.fillStyle = isCity ? '#bae6fd' : '#fde68a';
  ctx.font = 'bold 26px Inter, Arial, sans-serif';
  ctx.fillText(isCity ? 'CITY TRANSIT BAY →' : 'REGIONAL EXPRESS →', 256, 190);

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
  ctx.fillStyle = '#0284c7';
  ctx.fillRect(0, 0, 1024, 14);
  ctx.fillStyle = '#f59e0b';
  ctx.fillRect(0, 114, 1024, 14);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 48px Inter, Arial, sans-serif';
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

function getGantryPortalTexture(line1: string, line2: string, bg: string): THREE.CanvasTexture {
  const key = `portal_${line1}_${line2}_${bg}`;
  const existing = FASCIA_TEX_CACHE.get(key);
  if (existing) return existing;

  const cv = document.createElement('canvas');
  cv.width = 512;
  cv.height = 128;
  const ctx = cv.getContext('2d')!;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 128);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 6;
  ctx.strokeRect(8, 8, 496, 112);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 34px Inter, Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(line1, 256, 52);
  ctx.fillStyle = '#fde68a';
  ctx.font = 'bold 26px Inter, Arial, sans-serif';
  ctx.fillText(line2, 256, 94);

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.userData = { shared: true };
  FASCIA_TEX_CACHE.set(key, tex);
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
  ctx.fillStyle = '#0284c7';
  ctx.fillRect(0, 0, 256, 68);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 24px Inter, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('TRANSIT BOARD', 128, 44);

  const rows: [string, string, string][] = [
    ['C1-C4', 'METRO LINES', '#38bdf8'],
    ['C1', 'CLOCK PLAZA', '#22c55e'],
    ['C2', 'TECH EXPRESS', '#0ea5e9'],
    ['I1-I3', 'REGIONAL', '#fbbf24'],
    ['IC-10', 'GREENVALE', '#c084fc'],
    ['IC-50', 'PINECREST', '#34d399'],
  ];
  rows.forEach(([code, dest, col], idx) => {
    const y = 112 + idx * 60;
    ctx.fillStyle = '#111827';
    ctx.fillRect(14, y - 22, 228, 48);
    ctx.fillStyle = col;
    ctx.font = 'bold 20px monospace';
    ctx.textAlign = 'left';
    ctx.fillText(code, 22, y + 6);
    ctx.fillStyle = '#e2e8f0';
    ctx.font = 'bold 17px sans-serif';
    ctx.fillText(dest, 94, y + 6);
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

  const asphaltMat = MaterialLibrary.getRoadMaterial('urban', 4.5, 4);
  asphaltMat.polygonOffset = true;
  asphaltMat.polygonOffsetFactor = -1;
  asphaltMat.polygonOffsetUnits = -1;

  const concreteMat = MaterialLibrary.getConcreteMaterial(4, 2, 0xcfc9bc);
  const brickMat = MaterialLibrary.getFacadeMaterial('warmStone', 1, 5, 2, 0.25);
  const concourseMat = MaterialLibrary.getFacadeMaterial('curtainGlass', 0, 5, 2, 0.55);
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x1e2631, roughness: 0.36, metalness: 0.76 });
  const darkSlateMat = new THREE.MeshStandardMaterial({ color: 0x2a313c, roughness: 0.58, metalness: 0.25 });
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

  // Wide sweeping American Transit Wave Canopy (80 m width) across C1-C4 City Wing
  const canopyShape = new THREE.Shape();
  canopyShape.moveTo(-14.5, 5.4);
  canopyShape.quadraticCurveTo(0, 7.0, 12.2, 5.6);
  canopyShape.lineTo(12.2, 5.18);
  canopyShape.quadraticCurveTo(0, 6.55, -14.5, 5.02);
  canopyShape.closePath();

  const canopyGeo = new THREE.ExtrudeGeometry(canopyShape, {
    depth: 80,
    bevelEnabled: true,
    bevelThickness: 0.14,
    bevelSize: 0.12,
    bevelSegments: 2,
  });
  canopyGeo.rotateY(Math.PI / 2);
  canopyGeo.translate(-40, 0, 0);

  for (const term of TERMINALS) {
    const node = WORLD_NODES.find((n) => n.id === term.nodeId)!;
    const tg = new THREE.Group();
    tg.position.set(term.x, node.y, term.z);
    tg.rotation.y = term.yaw;

    // 1. Enlarged 104m x 86m Paved Transit Apron + 32m Wide Entrance/Exit Throat (+68m to junction)
    const apron = new THREE.Mesh(new THREE.BoxGeometry(104, 0.04, 86), asphaltMat);
    apron.position.set(0, -0.01, 4);
    apron.receiveShadow = true;
    tg.add(apron);

    const driveNeck = new THREE.Mesh(new THREE.BoxGeometry(32, 0.04, 34), asphaltMat);
    driveNeck.position.set(0, -0.01, 56);
    driveNeck.receiveShadow = true;
    tg.add(driveNeck);

    // Raised curb median divider separating inbound (+X) vs outbound (-X) terminal lanes
    const neckDivider = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.2, 26), tactileMat);
    neckDivider.position.set(0, 0.1, 54);
    tg.add(neckDivider);

    // 4 Dedicated Bus Staging / Layover Stalls along East/West perimeter aprons
    [-42, -33, 33, 42].forEach((lx) => {
      const boxOutline = new THREE.Mesh(
        new THREE.PlaneGeometry(4.6, 14.5),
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
      boxOutline.position.set(lx, 0.035, 30);
      const wheelStop = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.18, 0.32), tactileMat);
      wheelStop.position.set(lx, 0.09, 23.2);
      tg.add(boxOutline, wheelStop);
    });

    // 2. Two-Story American Brick-and-Curtain-Glass Intermodal Concourse (78m x 16m)
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(80, 0.72, 18), darkSlateMat);
    plinth.position.set(0, 0.36, -22);
    plinth.receiveShadow = true;

    const brickWings = new THREE.Mesh(new THREE.BoxGeometry(78, 9.6, 15.5), brickMat);
    brickWings.position.set(0, 5.4, -22);
    brickWings.castShadow = true;
    brickWings.receiveShadow = true;

    const glassLobby = new THREE.Mesh(new THREE.BoxGeometry(52, 8.8, 16.4), concourseMat);
    glassLobby.position.set(0, 5.0, -22);
    glassLobby.castShadow = true;
    glassLobby.receiveShadow = true;

    const lobbyGlow = new THREE.Mesh(
      new THREE.BoxGeometry(46, 3.6, 9),
      new THREE.MeshBasicMaterial({ color: 0xffedd5, toneMapped: false })
    );
    lobbyGlow.position.set(0, 2.5, -22);
    tg.add(plinth, brickWings, glassLobby, lobbyGlow);

    // Sweeping Cantilevered 80m American Wave Canopy over City Wing
    const mainCanopy = new THREE.Mesh(canopyGeo, steelMat);
    mainCanopy.position.set(0, 0.35, -14.5);
    mainCanopy.castShadow = true;
    tg.add(mainCanopy);

    const skylight = new THREE.Mesh(new THREE.PlaneGeometry(72, 4.2), skylightMat);
    skylight.rotation.x = -Math.PI / 2;
    skylight.position.set(0, 7.15, -12.8);
    tg.add(skylight);

    for (const lz of [-13.5, -9.2, -5.2]) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(74, 0.08, 0.26), warmLedMat);
      strip.position.set(0, 5.5, lz);
      tg.add(strip);
    }

    // Illuminated Rooftop Transit Center Signage Fascia
    const fascia = new THREE.Mesh(
      new THREE.PlaneGeometry(54, 2.8),
      new THREE.MeshBasicMaterial({ map: getFasciaTexture(term.name), toneMapped: false })
    );
    fascia.position.set(0, 8.8, -13.6);
    const fasciaBack = new THREE.Mesh(new THREE.BoxGeometry(54.6, 3.1, 0.55), steelMat);
    fasciaBack.position.set(0, 8.8, -13.9);
    tg.add(fascia, fasciaBack);

    // Digital Arrivals & Departures Matrix Totem beside central concourse entrance
    const totemBody = new THREE.Mesh(new THREE.BoxGeometry(2.6, 5.2, 0.5), steelMat);
    totemBody.position.set(-37, 2.6, -8.5);
    const totemFace = new THREE.Mesh(
      new THREE.PlaneGeometry(2.2, 4.4),
      new THREE.MeshBasicMaterial({ map: getDepartureTotemTexture(), toneMapped: false })
    );
    totemFace.position.set(-37, 2.6, -8.22);
    tg.add(totemBody, totemFace);

    // 3. City Wing Raised ADA Boarding Island (lz = -9.6, tactile edge at -5.7 facing C1-C4 at -3.8)
    const plat = new THREE.Mesh(new THREE.BoxGeometry(80, 0.18, 8.2), concreteMat);
    plat.position.set(0, 0.09, -9.6);
    plat.receiveShadow = true;
    const tactileStrip = new THREE.Mesh(new THREE.BoxGeometry(80, 0.19, 0.5), tactileMat);
    tactileStrip.position.set(0, 0.095, -5.75);
    tg.add(plat, tactileStrip);

    // Structural V-columns supporting canopy strictly ON the City boarding island
    for (let cx = -32; cx <= 32; cx += 16) {
      const colL = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 5.8, 10), steelMat);
      colL.position.set(cx - 0.65, 2.95, -9.8);
      colL.rotation.z = -0.14;
      colL.castShadow = true;
      const colR = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 5.8, 10), steelMat);
      colR.position.set(cx + 0.65, 2.95, -9.8);
      colR.rotation.z = 0.14;
      colR.castShadow = true;
      tg.add(colL, colR);
    }

    // 4. Intercity Express Wing Central Covered Island (lz = +9.8, tactile edge at +12.0 facing I1-I3 at +14.5)
    const icIsland = new THREE.Mesh(new THREE.BoxGeometry(62, 0.18, 4.8), concreteMat);
    icIsland.position.set(0, 0.09, 9.8);
    icIsland.receiveShadow = true;
    const icTactile = new THREE.Mesh(new THREE.BoxGeometry(62, 0.19, 0.45), tactileMat);
    icTactile.position.set(0, 0.095, 11.95);
    const icCanopy = new THREE.Mesh(new THREE.BoxGeometry(60, 0.3, 6.2), steelMat);
    icCanopy.position.set(0, 4.9, 9.8);
    icCanopy.castShadow = true;
    const icLightStrip = new THREE.Mesh(new THREE.BoxGeometry(58, 0.08, 0.26), warmLedMat);
    icLightStrip.position.set(0, 4.7, 9.8);
    tg.add(icIsland, icTactile, icCanopy, icLightStrip);

    for (const icx of [-24, -8, 8, 24]) {
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 4.9, 10), steelMat);
      p.position.set(icx, 2.45, 9.8);
      p.castShadow = true;
      tg.add(p);
    }

    // 5. Painted Drive-Through Bay Stencils & Hanging Wing Tags (C1-C4 & I1-I3)
    const cityBayCoords: [number, string][] = [
      [27, 'C1'],
      [9, 'C2'],
      [-9, 'C3'],
      [-27, 'C4'],
    ];
    for (const [bx, code] of cityBayCoords) {
      const stencil = new THREE.Mesh(
        new THREE.PlaneGeometry(14.0, 3.8),
        new THREE.MeshBasicMaterial({
          map: getBayStencilTexture(code, true),
          transparent: true,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -3,
          polygonOffsetUnits: -3,
        })
      );
      stencil.rotation.x = -Math.PI / 2;
      stencil.position.set(bx, 0.045, -3.8);
      const beam = new THREE.Mesh(new THREE.BoxGeometry(14.4, 0.24, 0.48), cityAccentMat);
      beam.position.set(bx, 5.4, -5.7);
      const bench = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.14, 0.65), woodMat);
      bench.position.set(bx, 0.68, -8.5);
      const bayTag = createLabelSprite(`${code} · CITY`, 5.8, '#ffffff', '#0369a1');
      bayTag.position.set(bx, 6.25, -5.5);
      tg.add(stencil, beam, bench, bayTag);
    }

    const icBayCoords: [number, string][] = [
      [22, 'I1'],
      [0, 'I2'],
      [-22, 'I3'],
    ];
    for (const [bx, code] of icBayCoords) {
      const stencil = new THREE.Mesh(
        new THREE.PlaneGeometry(12.2, 3.6),
        new THREE.MeshBasicMaterial({
          map: getBayStencilTexture(code, false),
          transparent: true,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -3,
          polygonOffsetUnits: -3,
        })
      );
      stencil.rotation.x = -Math.PI / 2;
      stencil.position.set(bx, 0.045, 14.5);
      const beam = new THREE.Mesh(new THREE.BoxGeometry(12.4, 0.24, 0.48), icAccentMat);
      beam.position.set(bx, 4.85, 12.1);
      const bench = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.14, 0.58), woodMat);
      bench.position.set(bx, 0.68, 9.8);
      const bayTag = createLabelSprite(`${code} · INTERCITY`, 5.8, '#ffffff', '#b45309');
      bayTag.position.set(bx, 5.75, 11.4);
      tg.add(stencil, beam, bench, bayTag);
    }

    // 6. American Overhead Steel Entrance / Exit Portal Gantries + High-Mast Lights + Perimeter Landscaping
    const portalConfigs: { px: number; l1: string; l2: string; bg: string; accent: THREE.Material }[] = [
      { px: -8.5, l1: 'TRANSIT EXIT', l2: 'ALL BUSES ONLY', bg: '#0f172a', accent: icAccentMat },
      { px: 8.5, l1: 'BUS TERMINAL ENTRY', l2: 'C1–C4  ·  I1–I3', bg: '#065f46', accent: cityAccentMat },
    ];
    for (const pc of portalConfigs) {
      const postL = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 6.0, 10), steelMat);
      postL.position.set(pc.px - 6.0, 3.0, 44);
      const postR = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 6.0, 10), steelMat);
      postR.position.set(pc.px + 6.0, 3.0, 44);
      const bar = new THREE.Mesh(new THREE.BoxGeometry(12.8, 0.45, 0.5), steelMat);
      bar.position.set(pc.px, 5.9, 44);
      const board = new THREE.Mesh(
        new THREE.BoxGeometry(10.8, 1.9, 0.22),
        new THREE.MeshBasicMaterial({ map: getGantryPortalTexture(pc.l1, pc.l2, pc.bg), toneMapped: false })
      );
      board.position.set(pc.px, 5.95, 44.32);
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(11.4, 0.22, 0.35), pc.accent);
      stripe.position.set(pc.px, 6.95, 44.1);
      tg.add(postL, postR, bar, board, stripe);
    }

    // High-mast Plaza Floodlights
    [
      [-48, -28],
      [48, -28],
      [-48, 42],
      [48, 42],
    ].forEach(([fx, fz]) => {
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.3, 14.5, 10), steelMat);
      mast.position.set(fx, 7.25, fz);
      const head = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.55, 1.0), floodLedMat);
      head.position.set(fx * 0.96, 14.3, fz * 0.94);
      head.lookAt(0, 0, 4);
      tg.add(mast, head);
    });

    // Outer landscaped median hedges & shade trees framing the transit plaza
    [-53.2, 53.2].forEach((hx) => {
      const hedge = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.15, 72), hedgeMat);
      hedge.position.set(hx, 0.58, 4);
      tg.add(hedge);
      for (let tz = -26; tz <= 34; tz += 15) {
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.28, 3.1, 8), trunkMat);
        trunk.position.set(hx, 1.55, tz);
        const crown = new THREE.Mesh(new THREE.IcosahedronGeometry(2.4, 1), hedgeMat);
        crown.position.set(hx, 4.3, tz);
        crown.castShadow = true;
        tg.add(trunk, crown);
      }
    });

    const termLabel = createLabelSprite(term.name, 30, '#0f172a', '#ffc20e');
    termLabel.position.set(0, 15.8, -22);
    tg.add(termLabel);

    group.add(tg);
  }

  return group;
}
