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
    const cosY = Math.cos(sp.yaw);
    const sinY = Math.sin(sp.yaw);

    const toWorld = (lx: number, lz: number): [number, number] => [
      cx + lx * cosY + lz * sinY,
      cz - lx * sinY + lz * cosY,
    ];

    // Drive-through parallel boarding bays (bus travels LEFT -X so right-hand doors +X face NORTH -Z onto platform!)
    // City Wing (C1-C3): alongside main concourse platform (lz = -0.3)
    // Intercity Wing (I1-I2): alongside raised central island platform (lz = +11.4)
    const baySpecs: { lx: number; lz: number; category: RouteCategory }[] = [
      { lx: 15, lz: -0.3, category: 'city' },
      { lx: 0, lz: -0.3, category: 'city' },
      { lx: -15, lz: -0.3, category: 'city' },
      { lx: 11, lz: 11.4, category: 'intercity' },
      { lx: -11, lz: 11.4, category: 'intercity' },
    ];

    const bayPoses: TerminalDef['bayPoses'] = baySpecs.map((b, i) => {
      const [wx, wz] = toWorld(b.lx, b.lz);
      return {
        bayIndex: i + 1,
        category: b.category,
        x: wx,
        y: node.y,
        z: wz,
        yaw: sp.yaw + Math.PI / 2, // heading local -X so right-hand curbside doors open onto -Z platform
      };
    });

    // Clean counter-clockwise one-way drive-through perimeter loop inside terminal apron (Entry +X -> Exit -X)
    const loopLocal: [number, number][] = [
      [8, 46],
      [25, 28],
      [27, 8],
      [22, -0.3],
      [-22, -0.3],
      [-27, 8],
      [-25, 28],
      [-8, 46],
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
  const key = `${code}_${isCity}_horiz`;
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
  ctx.font = 'bold 82px Inter, Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(code, 256, 108);

  ctx.fillStyle = isCity ? '#bae6fd' : '#fde68a';
  ctx.font = 'bold 28px Inter, Arial, sans-serif';
  ctx.fillText(isCity ? 'CITY 12M DOCK →' : 'INTERCITY MINI →', 256, 190);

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

  // Sweeping contoured canopy wave cross-section extruded along X across City Wing
  const canopyShape = new THREE.Shape();
  canopyShape.moveTo(-11.5, 5.2);
  canopyShape.quadraticCurveTo(0, 6.4, 9.2, 5.4);
  canopyShape.lineTo(9.2, 5.05);
  canopyShape.quadraticCurveTo(0, 6.0, -11.5, 4.85);
  canopyShape.closePath();

  const canopyGeo = new THREE.ExtrudeGeometry(canopyShape, {
    depth: 54,
    bevelEnabled: true,
    bevelThickness: 0.12,
    bevelSize: 0.1,
    bevelSegments: 2,
  });
  canopyGeo.rotateY(Math.PI / 2);
  canopyGeo.translate(-27, 0, 0);

  for (const term of TERMINALS) {
    const node = WORLD_NODES.find((n) => n.id === term.nodeId)!;
    const tg = new THREE.Group();
    tg.position.set(term.x, node.y, term.z);
    tg.rotation.y = term.yaw;

    // 1. Wide Terminal Paved Apron & Drive-Through Connector Driveway (+52 -> +4)
    const apron = new THREE.Mesh(new THREE.BoxGeometry(74, 0.04, 68), asphaltMat);
    apron.position.set(0, -0.01, 6);
    apron.receiveShadow = true;
    tg.add(apron);

    const driveNeck = new THREE.Mesh(new THREE.BoxGeometry(24, 0.04, 24), asphaltMat);
    driveNeck.position.set(0, -0.01, 44);
    driveNeck.receiveShadow = true;
    tg.add(driveNeck);

    // Median divider on entry/exit driveway neck separating IN (+X) from OUT (-X)
    const neckDivider = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.18, 18), tactileMat);
    neckDivider.position.set(0, 0.09, 43);
    tg.add(neckDivider);

    // Dedicated Bus Layover Parking Stalls (far southern flanks clear of drive-through loop)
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
      boxOutline.position.set(lx, 0.035, 22);
      const wheelStop = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.16, 0.28), tactileMat);
      wheelStop.position.set(lx, 0.08, 15.8);
      tg.add(boxOutline, wheelStop);
    });

    // 2. Architectural Glazed Concourse Building + Granite Base Plinth
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(54, 0.65, 15), darkSlateMat);
    plinth.position.set(0, 0.32, -16.5);
    plinth.receiveShadow = true;
    const hall = new THREE.Mesh(new THREE.BoxGeometry(52, 8.0, 13.5), concourseMat);
    hall.position.set(0, 4.6, -16.5);
    hall.castShadow = true;
    hall.receiveShadow = true;
    const concourseCore = new THREE.Mesh(
      new THREE.BoxGeometry(46, 3.2, 8),
      new THREE.MeshBasicMaterial({ color: 0xffedd5, toneMapped: false })
    );
    concourseCore.position.set(0, 2.2, -16.5);
    tg.add(plinth, hall, concourseCore);

    // Cantilevered Sweeping Terminal Wave Canopy over City Wing
    const mainCanopy = new THREE.Mesh(canopyGeo, steelMat);
    mainCanopy.position.set(0, 0.3, -11.8);
    mainCanopy.castShadow = true;
    tg.add(mainCanopy);

    const skylight = new THREE.Mesh(new THREE.PlaneGeometry(48, 3.6), skylightMat);
    skylight.rotation.x = -Math.PI / 2;
    skylight.position.set(0, 6.45, -10.3);
    tg.add(skylight);

    for (const lz of [-9.5, -5.8, -2.5]) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(48, 0.08, 0.24), warmLedMat);
      strip.position.set(0, 5.25, lz);
      tg.add(strip);
    }

    // Illuminated Rooftop Signage Fascia
    const fascia = new THREE.Mesh(
      new THREE.PlaneGeometry(38, 2.4),
      new THREE.MeshBasicMaterial({ map: getFasciaTexture(term.name), toneMapped: false })
    );
    fascia.position.set(0, 7.6, -9.1);
    const fasciaBack = new THREE.Mesh(new THREE.BoxGeometry(38.4, 2.6, 0.45), steelMat);
    fasciaBack.position.set(0, 7.6, -9.35);
    tg.add(fascia, fasciaBack);

    // Digital Departure-Board Totem beside concourse entrance
    const totemBody = new THREE.Mesh(new THREE.BoxGeometry(2.2, 4.4, 0.42), steelMat);
    totemBody.position.set(-25, 2.35, -6.5);
    const totemFace = new THREE.Mesh(
      new THREE.PlaneGeometry(1.9, 3.8),
      new THREE.MeshBasicMaterial({ map: getDepartureTotemTexture(), toneMapped: false })
    );
    totemFace.position.set(-25, 2.35, -6.27);
    tg.add(totemBody, totemFace);

    // 3. City Wing Raised Tactile Boarding Platform (lz = -5.8, tactile edge at -2.2)
    const plat = new THREE.Mesh(new THREE.BoxGeometry(54, 0.16, 7.4), concreteMat);
    plat.position.set(0, 0.08, -5.8);
    plat.receiveShadow = true;
    const tactileStrip = new THREE.Mesh(new THREE.BoxGeometry(54, 0.17, 0.45), tactileMat);
    tactileStrip.position.set(0, 0.085, -2.25);
    tg.add(plat, tactileStrip);

    // Structural V-columns supporting canopy strictly ON the City boarding island
    for (let cx = -21; cx <= 21; cx += 10.5) {
      const colL = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 5.4, 10), steelMat);
      colL.position.set(cx - 0.55, 2.75, -6.0);
      colL.rotation.z = -0.14;
      colL.castShadow = true;
      const colR = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 5.4, 10), steelMat);
      colR.position.set(cx + 0.55, 2.75, -6.0);
      colR.rotation.z = 0.14;
      colR.castShadow = true;
      tg.add(colL, colR);
    }

    // 4. Intercity Wing Central Boarding Island (lz = +7.2, tactile edge at +9.2 facing I1-I2 at +11.4)
    const icIsland = new THREE.Mesh(new THREE.BoxGeometry(36, 0.16, 4.2), concreteMat);
    icIsland.position.set(0, 0.08, 7.2);
    icIsland.receiveShadow = true;
    const icTactile = new THREE.Mesh(new THREE.BoxGeometry(36, 0.17, 0.42), tactileMat);
    icTactile.position.set(0, 0.085, 9.15);
    const icCanopy = new THREE.Mesh(new THREE.BoxGeometry(34, 0.28, 5.4), steelMat);
    icCanopy.position.set(0, 4.7, 7.2);
    icCanopy.castShadow = true;
    const icLightStrip = new THREE.Mesh(new THREE.BoxGeometry(32, 0.08, 0.24), warmLedMat);
    icLightStrip.position.set(0, 4.5, 7.2);
    tg.add(icIsland, icTactile, icCanopy, icLightStrip);

    for (const icx of [-12, 0, 12]) {
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.18, 4.7, 10), steelMat);
      p.position.set(icx, 2.35, 7.2);
      p.castShadow = true;
      tg.add(p);
    }

    // 5. Painted Drive-Through Bay Stencils & Hanging Wing Tags (C1-C3 & I1-I2)
    const cityBayCoords: [number, string][] = [
      [15, 'C1'],
      [0, 'C2'],
      [-15, 'C3'],
    ];
    for (const [bx, code] of cityBayCoords) {
      const stencil = new THREE.Mesh(
        new THREE.PlaneGeometry(12.2, 3.6),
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
      stencil.position.set(bx, 0.045, -0.3);
      const beam = new THREE.Mesh(new THREE.BoxGeometry(12.8, 0.22, 0.45), cityAccentMat);
      beam.position.set(bx, 5.15, -2.2);
      const bench = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.12, 0.62), woodMat);
      bench.position.set(bx, 0.65, -4.8);
      const bayTag = createLabelSprite(`${code} · CITY`, 5.2, '#ffffff', '#0369a1');
      bayTag.position.set(bx, 6.0, -2.0);
      tg.add(stencil, beam, bench, bayTag);
    }

    const icBayCoords: [number, string][] = [
      [11, 'I1'],
      [-11, 'I2'],
    ];
    for (const [bx, code] of icBayCoords) {
      const stencil = new THREE.Mesh(
        new THREE.PlaneGeometry(10.5, 3.4),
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
      stencil.position.set(bx, 0.045, 11.4);
      const beam = new THREE.Mesh(new THREE.BoxGeometry(11.0, 0.22, 0.45), icAccentMat);
      beam.position.set(bx, 4.65, 9.2);
      const bench = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.12, 0.56), woodMat);
      bench.position.set(bx, 0.65, 7.2);
      const bayTag = createLabelSprite(`${code} · INTERCITY`, 5.2, '#ffffff', '#b45309');
      bayTag.position.set(bx, 5.5, 8.6);
      tg.add(stencil, beam, bench, bayTag);
    }

    // 6. Entrance / Exit Arch Portals, High-Mast Floodlights & Outer Landscaping
    [-6.5, 6.5].forEach((px, idx) => {
      const portalL = new THREE.Mesh(new THREE.BoxGeometry(0.42, 5.4, 0.42), steelMat);
      portalL.position.set(px - 4.2, 2.7, 37);
      const portalR = new THREE.Mesh(new THREE.BoxGeometry(0.42, 5.4, 0.42), steelMat);
      portalR.position.set(px + 4.2, 2.7, 37);
      const topBar = new THREE.Mesh(
        new THREE.BoxGeometry(9.0, 0.65, 0.55),
        idx === 0 ? icAccentMat : cityAccentMat
      );
      topBar.position.set(px, 5.3, 37);
      tg.add(portalL, portalR, topBar);
    });

    [
      [-34, -22],
      [34, -22],
      [-34, 34],
      [34, 34],
    ].forEach(([fx, fz]) => {
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.28, 12.5, 10), steelMat);
      mast.position.set(fx, 6.25, fz);
      const head = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.5, 0.9), floodLedMat);
      head.position.set(fx * 0.96, 12.3, fz * 0.94);
      head.lookAt(0, 0, 4);
      tg.add(mast, head);
    });

    [-38.5, 38.5].forEach((hx) => {
      const hedge = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.1, 48), hedgeMat);
      hedge.position.set(hx, 0.55, 4);
      tg.add(hedge);
      for (let tz = -18; tz <= 22; tz += 12) {
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.25, 2.8, 8), trunkMat);
        trunk.position.set(hx, 1.4, tz);
        const crown = new THREE.Mesh(new THREE.IcosahedronGeometry(2.2, 1), hedgeMat);
        crown.position.set(hx, 3.9, tz);
        crown.castShadow = true;
        tg.add(trunk, crown);
      }
    });

    const termLabel = createLabelSprite(term.name, 26, '#0f172a', '#ffc20e');
    termLabel.position.set(0, 13.8, -16.5);
    tg.add(termLabel);

    group.add(tg);
  }

  return group;
}
