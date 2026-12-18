import * as THREE from 'three';
import { BusArchetype, RimFinish, TransmissionGear } from '../../types/game';
import { MaterialLibrary } from '../materials/MaterialLibrary';
import { MechanicalRig } from './VehiclePhysics';

const DISPLAY_TEXTURE_CACHE = new Map<string, THREE.CanvasTexture>();

export function getDestinationTexture(text: string): THREE.CanvasTexture {
  const existing = DISPLAY_TEXTURE_CACHE.get(text);
  if (existing) return existing;

  const canvas = document.createElement('canvas');
  canvas.width = 360;
  canvas.height = 56;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#07090d';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = '#11161f';
  for (let x = 2; x < canvas.width; x += 6) {
    ctx.fillRect(x, 2, 1, canvas.height - 4);
  }

  ctx.fillStyle = '#ffb703';
  ctx.font = 'bold 27px "Consolas", "Courier New", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, canvas.width / 2, canvas.height / 2 + 1, canvas.width - 18);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.userData = { shared: true };
  DISPLAY_TEXTURE_CACHE.set(text, tex);
  return tex;
}

const SHARED_TIRE_GEO = new THREE.CylinderGeometry(0.52, 0.52, 0.34, 24);
const SHARED_TIRE_BEVEL_GEO = new THREE.TorusGeometry(0.42, 0.1, 10, 24);
const SHARED_RIM_GEO = new THREE.CylinderGeometry(0.32, 0.32, 0.35, 16);
const SHARED_ALLOY_RING_GEO = new THREE.TorusGeometry(0.31, 0.032, 8, 20);
const SHARED_HUB_GEO = new THREE.CylinderGeometry(0.11, 0.11, 0.39, 12);
const SHARED_SPOKE_GEO = new THREE.BoxGeometry(0.36, 0.48, 0.055);

const SKIN_MATS = [0xf1c9a5, 0xc68642, 0x8d5524, 0xe0ac69].map(
  (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.8 })
);
const CLOTH_MATS = [0xd33f49, 0x2d6cdf, 0x3aa17e, 0xe9b824, 0x7048e8, 0xeeeeee, 0x333a40].map(
  (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.85 })
);

function createPersonMesh(x: number, y: number, z: number, idx: number): THREE.Group {
  const g = new THREE.Group();
  const torso = new THREE.Mesh(
    new THREE.BoxGeometry(0.42, 0.54, 0.32),
    CLOTH_MATS[idx % CLOTH_MATS.length]
  );
  torso.position.y = y + 0.28;
  const head = new THREE.Mesh(
    new THREE.SphereGeometry(0.18, 10, 8),
    SKIN_MATS[idx % SKIN_MATS.length]
  );
  head.position.y = y + 0.7;
  g.add(torso, head);
  g.position.set(x, 0, z);
  return g;
}

function createWheelAssembly(
  rimMat: THREE.Material,
  tireMat: THREE.Material,
  scaleFactor = 1.0
): { steerPivot: THREE.Group; spinGroup: THREE.Group } {
  const steerPivot = new THREE.Group();
  const spinGroup = new THREE.Group();
  spinGroup.scale.setScalar(scaleFactor);

  const tire = new THREE.Mesh(SHARED_TIRE_GEO, tireMat);
  tire.rotation.z = Math.PI / 2;
  tire.castShadow = true;

  // Sculpted sidewall bevel rings
  [-0.14, 0.14].forEach((ox) => {
    const sw = new THREE.Mesh(SHARED_TIRE_BEVEL_GEO, tireMat);
    sw.rotation.y = Math.PI / 2;
    sw.position.x = ox;
    spinGroup.add(sw);
  });

  const rim = new THREE.Mesh(SHARED_RIM_GEO, rimMat);
  rim.rotation.z = Math.PI / 2;

  // Recessed outer alloy ring
  [-0.17, 0.17].forEach((ox) => {
    const ring = new THREE.Mesh(SHARED_ALLOY_RING_GEO, rimMat);
    ring.rotation.y = Math.PI / 2;
    ring.position.x = ox;
    spinGroup.add(ring);
  });

  const hub = new THREE.Mesh(SHARED_HUB_GEO, rimMat);
  hub.rotation.z = Math.PI / 2;

  // 5-spoke metallic alloy pattern
  for (let i = 0; i < 3; i++) {
    const sp = new THREE.Mesh(SHARED_SPOKE_GEO, rimMat);
    sp.rotation.x = (i * Math.PI) / 3;
    spinGroup.add(sp);
  }

  spinGroup.add(tire, rim, hub);
  steerPivot.add(spinGroup);
  return { steerPivot, spinGroup };
}

/**
 * Builds a contoured, beveled PBR bus (City 12m/12.5m or Intercity Mini-Bus 7.2m/8m)
 * with clearcoat bodywork, recessed wheel arches, left-hand 3D cockpit, and right-hand curbside doors.
 */
export function buildProceduralBus(opts: {
  archetype: BusArchetype;
  livery: [string, string, string];
  rimFinish: RimFinish;
  displayText: string;
  withHeadlightSpot?: boolean;
}): MechanicalRig {
  const { archetype, livery, rimFinish, displayText, withHeadlightSpot = false } = opts;
  const L = archetype.length;
  const W = archetype.width;
  const H = archetype.height;
  const isMini = archetype.category === 'intercity';
  const wheelScale = isMini ? 0.86 : 1.0;

  const root = new THREE.Group();
  const chassis = new THREE.Group();
  root.add(chassis);

  // Soft Contact AO Shadow Decal underneath bus
  const contactShadow = new THREE.Mesh(
    new THREE.PlaneGeometry(W * 1.24, L * 1.08),
    MaterialLibrary.getContactShadowMaterial()
  );
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.y = 0.025;
  root.add(contactShadow);

  // PBR Automotive Materials
  const bodyMat = MaterialLibrary.createAutomotivePaint(livery[0]);
  const roofMat = MaterialLibrary.createAutomotivePaint(livery[1]);
  const stripeMat = MaterialLibrary.createAutomotivePaint(livery[2]);
  const darkTrimMat = new THREE.MeshStandardMaterial({ color: 0x161a20, roughness: 0.6, metalness: 0.25 });
  const floorMat = new THREE.MeshStandardMaterial({ color: 0x2a313b, roughness: 0.85 });
  const chromeMat = MaterialLibrary.getRimMaterial('chrome');
  const rimMat = MaterialLibrary.getRimMaterial(rimFinish);
  const tireMat = MaterialLibrary.getTireRubberMaterial();

  const glassMat = new THREE.MeshPhysicalMaterial({
    color: archetype.tinted ? 0x193242 : 0x8ec4de,
    transparent: true,
    opacity: archetype.tinted ? 0.5 : 0.28,
    roughness: 0.06,
    metalness: 0.15,
    clearcoat: 1.0,
    depthWrite: false,
    side: THREE.DoubleSide,
    envMapIntensity: 1.6,
  });

  const interiorLightMaterial = new THREE.MeshStandardMaterial({
    color: 0xfff3d4,
    emissive: new THREE.Color(0xffe09c),
    emissiveIntensity: 0.15,
    roughness: 0.4,
  });
  const headlightMaterial = new THREE.MeshStandardMaterial({
    color: 0xfffaf0,
    emissive: new THREE.Color(0xfff1c4),
    emissiveIntensity: 0.65,
    roughness: 0.15,
  });
  const brakeMaterial = new THREE.MeshStandardMaterial({
    color: 0x661010,
    emissive: new THREE.Color(0x220000),
    emissiveIntensity: 0.1,
    roughness: 0.2,
  });
  const reverseMaterial = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    emissive: new THREE.Color(0xffffff),
    emissiveIntensity: 0.05,
    roughness: 0.2,
  });
  const leftIndicatorMaterial = new THREE.MeshStandardMaterial({
    color: 0xffaa00,
    emissive: new THREE.Color(0xff9900),
    emissiveIntensity: 0.08,
    roughness: 0.2,
  });
  const rightIndicatorMaterial = new THREE.MeshStandardMaterial({
    color: 0xffaa00,
    emissive: new THREE.Color(0xff9900),
    emissiveIntensity: 0.08,
    roughness: 0.2,
  });

  // 1. Contoured Beveled Lower Body & Aerodynamic Front Fascia via ExtrudeGeometry (side profile extruded across width)
  const lowerTopY = 1.56;
  const skirtY = 0.42;
  const halfL = L / 2;

  const sideShape = new THREE.Shape();
  sideShape.moveTo(-halfL + 0.15, skirtY);
  sideShape.lineTo(halfL - 0.1, skirtY);
  sideShape.quadraticCurveTo(halfL + 0.06, skirtY + 0.25, halfL - 0.08, lowerTopY);
  sideShape.lineTo(-halfL + 0.25, lowerTopY);
  sideShape.quadraticCurveTo(-halfL - 0.08, 0.95, -halfL + 0.15, skirtY);

  const bodyExtrude = new THREE.ExtrudeGeometry(sideShape, {
    depth: W - 0.14,
    bevelEnabled: true,
    bevelThickness: 0.07,
    bevelSize: 0.06,
    bevelSegments: 3,
  });
  // Rotate so shape X maps to local -Z (nose at -L/2 -> +halfL? Wait: shape X = +halfL is nose if rotated!)
  // Let's map shape X -> +Z (rear) / -Z (front): rotateY(Math.PI / 2) maps shape +X -> -Z (front nose)!
  bodyExtrude.rotateY(Math.PI / 2);
  bodyExtrude.translate(-(W - 0.14) / 2, 0, 0);
  const bodyMesh = new THREE.Mesh(bodyExtrude, bodyMat);
  bodyMesh.castShadow = true;
  bodyMesh.receiveShadow = true;
  chassis.add(bodyMesh);

  const addBox = (
    w: number,
    h: number,
    d: number,
    mat: THREE.Material,
    x: number,
    y: number,
    z: number,
    cast = true
  ) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    m.castShadow = cast;
    m.receiveShadow = true;
    chassis.add(m);
    return m;
  };

  // Floor deck & underbody chassis frame
  addBox(W - 0.24, 0.16, L - 0.4, floorMat, 0, 0.88, 0);
  addBox(W + 0.04, 0.24, 0.3, darkTrimMat, 0, 0.48, -halfL - 0.04); // front bumper
  addBox(W + 0.04, 0.26, 0.3, darkTrimMat, 0, 0.48, halfL + 0.04); // rear bumper

  // Metallic accent stripe
  addBox(W + 0.03, 0.12, L - 0.22, stripeMat, 0, 1.5, 0, false);

  // 2. Sculpted Contoured Roof Shell & EV/HVAC Pod
  const cabinH = H - lowerTopY;
  const roofY = H;
  const roofShape = new THREE.Shape();
  roofShape.moveTo(-halfL + 0.2, roofY - 0.24);
  roofShape.lineTo(halfL - 0.35, roofY - 0.24);
  roofShape.quadraticCurveTo(halfL - 0.08, roofY - 0.08, halfL - 0.28, roofY);
  roofShape.lineTo(-halfL + 0.3, roofY);
  roofShape.quadraticCurveTo(-halfL + 0.08, roofY - 0.08, -halfL + 0.2, roofY - 0.24);

  const roofExtrude = new THREE.ExtrudeGeometry(roofShape, {
    depth: W - 0.2,
    bevelEnabled: true,
    bevelThickness: 0.06,
    bevelSize: 0.05,
    bevelSegments: 2,
  });
  roofExtrude.rotateY(Math.PI / 2);
  roofExtrude.translate(-(W - 0.2) / 2, 0, 0);
  const roofMesh = new THREE.Mesh(roofExtrude, roofMat);
  roofMesh.castShadow = true;
  chassis.add(roofMesh);

  // Rooftop HVAC / EV battery fairing
  addBox(W * 0.56, 0.24, L * 0.28, chromeMat, 0, roofY + 0.14, L * 0.08);
  // Interior ceiling LED strip
  addBox(0.55, 0.04, L - 1.6, interiorLightMaterial, 0, roofY - 0.26, 0, false);

  // 3. Panoramic Cabin Glazing & Sleek Window Pillars (A/B/C/D pillars)
  const glassY = lowerTopY + cabinH * 0.44;
  const glassH = cabinH * 0.84;
  addBox(W - 0.02, glassH, L - 0.5, glassMat, 0, glassY, 0, false);

  // Front A-pillars & raked panoramic windshield
  [-1, 1].forEach((side) => {
    const ap = addBox(0.11, glassH + 0.12, 0.14, darkTrimMat, side * (W / 2 - 0.04), glassY, -halfL + 0.28);
    ap.rotation.x = 0.14;
  });
  const frontWs = addBox(W - 0.18, glassH + 0.04, 0.05, glassMat, 0, glassY, -halfL + 0.12, false);
  frontWs.rotation.x = 0.14;
  addBox(W - 0.22, glassH - 0.05, 0.05, glassMat, 0, glassY, halfL - 0.05, false);

  for (let z = -halfL + 1.5; z < halfL - 0.4; z += 2.2) {
    addBox(0.08, glassH + 0.05, 0.11, darkTrimMat, -W / 2 + 0.02, glassY, z, false);
    addBox(0.08, glassH + 0.05, 0.11, darkTrimMat, W / 2 - 0.02, glassY, z, false);
  }

  // Front grille & chrome badge
  addBox(W * 0.48, 0.28, 0.06, darkTrimMat, 0, 0.88, -halfL - 0.04, false);
  addBox(0.42, 0.09, 0.07, chromeMat, 0, 1.24, -halfL - 0.04, false);

  // 4. Side Wing Mirrors (reflective) & Interior Mirror
  const mirrorGlassMat = new THREE.MeshStandardMaterial({
    color: 0xe0f2fe,
    roughness: 0.04,
    metalness: 0.96,
    envMapIntensity: 1.9,
  });
  [-1, 1].forEach((side) => {
    addBox(0.42, 0.05, 0.05, darkTrimMat, side * (W / 2 + 0.2), 2.2, -halfL + 0.65, false);
    const housing = addBox(0.09, 0.4, 0.15, darkTrimMat, side * (W / 2 + 0.42), 2.1, -halfL + 0.65, false);
    housing.rotation.y = side * -0.22;
    const face = addBox(0.07, 0.34, 0.03, mirrorGlassMat, side * (W / 2 + 0.42), 2.1, -halfL + 0.72, false);
    face.rotation.y = side * -0.22;
  });
  addBox(0.32, 0.09, 0.04, mirrorGlassMat, -0.24, 2.48, -halfL + 0.32, false);

  // 5. Twin Windshield Wipers
  const wipers: { pivot: THREE.Group; baseAngle: number }[] = [];
  [-0.45, 0.45].forEach((wx) => {
    const pivot = new THREE.Group();
    pivot.position.set(wx, lowerTopY + 0.06, -halfL + 0.05);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.74, 0.035), darkTrimMat);
    arm.position.y = 0.37;
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.56, 0.04), darkTrimMat);
    blade.position.set(0.03, 0.48, -0.01);
    pivot.add(arm, blade);
    const baseAngle = -0.95;
    pivot.rotation.z = baseAngle;
    chassis.add(pivot);
    wipers.push({ pivot, baseAngle });
  });

  // 6. Full Lighting Rig (Headlights, DRLs, Brakes, Reverse, Turn Signals)
  [-1, 1].forEach((side) => {
    addBox(0.46, 0.16, 0.07, headlightMaterial, side * (W * 0.34), 0.88, -halfL - 0.05, false);
    addBox(0.4, 0.18, 0.07, brakeMaterial, side * (W * 0.34), 1.02, halfL + 0.04, false);
    addBox(0.22, 0.12, 0.07, reverseMaterial, side * (W * 0.2), 0.82, halfL + 0.04, false);

    const indMat = side < 0 ? leftIndicatorMaterial : rightIndicatorMaterial;
    addBox(0.18, 0.14, 0.08, indMat, side * (W * 0.45), 0.88, -halfL - 0.04, false);
    addBox(0.18, 0.14, 0.08, indMat, side * (W * 0.45), 1.02, halfL + 0.04, false);
  });

  let headlightSpot: THREE.SpotLight | undefined;
  if (withHeadlightSpot) {
    headlightSpot = new THREE.SpotLight(0xfff1c4, 0, 68, 0.58, 0.55, 1.1);
    headlightSpot.position.set(0, 1.25, -halfL - 0.2);
    const spotTarget = new THREE.Object3D();
    spotTarget.position.set(0, 0.15, -halfL - 26);
    chassis.add(spotTarget);
    headlightSpot.target = spotTarget;
    chassis.add(headlightSpot);
  }

  // 7. LED Matrix Destination Boards (Front, Rear & Curbside)
  const dispTex = getDestinationTexture(displayText);
  const destinationBoards: THREE.Mesh[] = [];
  const boardPos: [number, number, number, number][] = [
    [0, H - 0.22, -halfL + 0.14, 0],
    [0, H - 0.22, halfL - 0.02, Math.PI],
  ];
  for (const [bx, by, bz, ry] of boardPos) {
    const board = new THREE.Mesh(
      new THREE.PlaneGeometry(W - 0.55, 0.3),
      new THREE.MeshBasicMaterial({ map: dispTex, toneMapped: false })
    );
    board.position.set(bx, by, bz);
    board.rotation.y = ry;
    chassis.add(board);
    destinationBoards.push(board);
  }

  // 8. Dual Pneumatic Doors on Right-Hand Curbside (+X)
  const doorPanels: { mesh: THREE.Object3D; closedZ: number; openDir: number; xBase: number }[] = [];
  const doorPositions = isMini ? [-halfL + 1.5] : [-halfL + 1.55, 0.4];
  const xBase = W / 2 + 0.01;

  for (const dz of doorPositions) {
    for (const [offset, dir] of [
      [-0.28, -1],
      [0.28, 1],
    ] as [number, number][]) {
      const leaf = new THREE.Group();
      const frame = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.78, 0.54), darkTrimMat);
      const pane = new THREE.Mesh(new THREE.BoxGeometry(0.07, 1.38, 0.42), glassMat);
      pane.position.y = 0.12;
      leaf.add(frame, pane);
      leaf.position.set(xBase, 1.48, dz + offset);
      chassis.add(leaf);
      doorPanels.push({ mesh: leaf, closedZ: dz + offset, openDir: dir, xBase });
    }
  }

  // 9. Left-Hand Drive 3D Cockpit (Driver seat, Dashboard LCD, Animated Steering Wheel, Grab Poles)
  const driverX = -W * 0.28;
  const driverMesh = createPersonMesh(driverX, 1.02, -halfL + 1.15, 5);
  chassis.add(driverMesh);

  // Driver seat backrest & dashboard console
  addBox(0.55, 0.65, 0.12, darkTrimMat, driverX, 1.42, -halfL + 1.38, false);
  addBox(0.95, 0.44, 0.48, darkTrimMat, driverX, 1.32, -halfL + 0.48, false);

  const dashCanvas = document.createElement('canvas');
  dashCanvas.width = 256;
  dashCanvas.height = 112;
  const dashCtx = dashCanvas.getContext('2d')!;
  const dashTex = new THREE.CanvasTexture(dashCanvas);
  dashTex.colorSpace = THREE.SRGBColorSpace;

  let lastDashSig = '';
  const updateDashboard = (
    speedKmh: number,
    gear: TransmissionGear,
    doorsOpen: boolean,
    lightsOn: boolean,
    wipersOn: boolean,
    leftInd: boolean,
    rightInd: boolean,
    nextStop: string
  ) => {
    const sig = `${speedKmh}|${gear}|${doorsOpen}|${lightsOn}|${wipersOn}|${leftInd}|${rightInd}|${nextStop}`;
    if (sig === lastDashSig) return;
    lastDashSig = sig;

    dashCtx.fillStyle = '#060a12';
    dashCtx.fillRect(0, 0, 256, 112);
    dashCtx.strokeStyle = '#1e293b';
    dashCtx.lineWidth = 3;
    dashCtx.strokeRect(2, 2, 252, 108);

    // Speed & Gear
    dashCtx.fillStyle = '#38bdf8';
    dashCtx.font = 'bold 42px monospace';
    dashCtx.textAlign = 'left';
    dashCtx.fillText(String(speedKmh).padStart(3, '0'), 14, 48);
    dashCtx.fillStyle = '#94a3b8';
    dashCtx.font = 'bold 13px sans-serif';
    dashCtx.fillText('KM/H', 16, 66);

    dashCtx.fillStyle = gear === 'R' ? '#f87171' : gear === 'N' ? '#fbbf24' : '#4ade80';
    dashCtx.font = 'bold 28px monospace';
    dashCtx.fillText(gear, 118, 48);

    // Blinking indicator arrows
    dashCtx.fillStyle = leftInd ? '#4ade80' : '#1e293b';
    dashCtx.font = 'bold 18px sans-serif';
    dashCtx.fillText('◀', 110, 72);
    dashCtx.fillStyle = rightInd ? '#4ade80' : '#1e293b';
    dashCtx.fillText('▶', 132, 72);

    // Speed bar
    dashCtx.fillStyle = '#1e293b';
    dashCtx.fillRect(14, 80, 140, 8);
    const ratio = Math.min(1, speedKmh / 90);
    dashCtx.fillStyle = ratio > 0.78 ? '#f59e0b' : '#22d3ee';
    dashCtx.fillRect(14, 80, Math.round(140 * ratio), 8);

    const pill = (x: number, y: number, label: string, on: boolean, onCol: string) => {
      dashCtx.fillStyle = on ? onCol : '#1e293b';
      dashCtx.fillRect(x, y, 76, 22);
      dashCtx.fillStyle = on ? '#090d16' : '#64748b';
      dashCtx.font = 'bold 11px sans-serif';
      dashCtx.textAlign = 'center';
      dashCtx.fillText(label, x + 38, y + 15);
    };
    pill(168, 12, 'DOORS', doorsOpen, '#38bdf8');
    pill(168, 40, 'LIGHTS', lightsOn, '#fde047');
    pill(168, 68, 'WIPERS', wipersOn, '#4ade80');

    if (nextStop) {
      dashCtx.fillStyle = '#fbbf24';
      dashCtx.font = 'bold 11px sans-serif';
      dashCtx.textAlign = 'left';
      dashCtx.fillText(nextStop.slice(0, 24), 14, 102);
    }
    dashTex.needsUpdate = true;
  };
  updateDashboard(0, 'D', false, false, false, false, false, '');

  const dashScreen = new THREE.Mesh(
    new THREE.PlaneGeometry(0.56, 0.24),
    new THREE.MeshBasicMaterial({ map: dashTex, toneMapped: false })
  );
  dashScreen.position.set(driverX, 1.54, -halfL + 0.62);
  dashScreen.rotation.x = -0.38;
  chassis.add(dashScreen);

  // Tilted Steering Column + 3D Steering Wheel
  const steerCol = new THREE.Group();
  steerCol.position.set(driverX, 1.52, -halfL + 0.78);
  steerCol.rotation.x = -0.68;
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.036, 0.3, 10), darkTrimMat);
  shaft.rotation.x = Math.PI / 2;
  shaft.position.z = -0.15;
  steerCol.add(shaft);

  const steeringWheel = new THREE.Group();
  const wRim = new THREE.Mesh(new THREE.TorusGeometry(0.21, 0.022, 10, 24), darkTrimMat);
  const wHub = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.052, 0.04, 12), stripeMat);
  wHub.rotation.x = Math.PI / 2;
  const sp1 = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.03, 0.02), darkTrimMat);
  const sp2 = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.2, 0.02), darkTrimMat);
  sp2.position.y = -0.1;
  steeringWheel.add(wRim, wHub, sp1, sp2);
  steerCol.add(steeringWheel);
  chassis.add(steerCol);

  const cockpitEyeLocal = new THREE.Vector3(driverX, 2.02, -halfL + 1.08);

  // Interior vertical grab poles & seated passenger slots
  const passengerMeshes: THREE.Object3D[] = [];
  const pCount = isMini ? 6 : 12;
  for (let i = 0; i < pCount; i++) {
    const rowIdx = Math.floor(i / 2);
    const px = (i % 2 === 0 ? -1 : 1) * (W * 0.26);
    const pz = -halfL + 2.6 + rowIdx * ((L - 4.4) / Math.max(2, pCount / 2 - 1));
    const person = createPersonMesh(px, 1.04, pz, i);
    person.visible = false;
    chassis.add(person);
    passengerMeshes.push(person);

    if (i % 4 === 0) {
      addBox(0.04, cabinH + 0.3, 0.04, chromeMat, px * 0.55, 1.9, pz, false);
    }
  }

  // 10. Recessed Wheel Arches & Mechanical Wheel Rigs
  const frontSteerPivots: THREE.Group[] = [];
  const wheelSpinGroups: THREE.Group[] = [];
  const zFront = -archetype.wheelbase * 0.52;
  const zRear = archetype.wheelbase * 0.48;

  for (const [zPos, isFront] of [
    [zFront, true],
    [zRear, false],
  ] as [number, boolean][]) {
    // Left (-X) then Right (+X) so frontSteerPivots[0] = Left, [1] = Right for Ackermann
    for (const side of [-1, 1]) {
      // Recessed inner wheel well + outer arch lip
      addBox(0.28, 0.72 * wheelScale, 1.38 * wheelScale, darkTrimMat, side * (W / 2 - 0.14), 0.58 * wheelScale, zPos, false);
      const { steerPivot, spinGroup } = createWheelAssembly(rimMat, tireMat, wheelScale);
      steerPivot.position.set(side * (W / 2 - 0.1), 0.52 * wheelScale, zPos);
      root.add(steerPivot);
      if (isFront) frontSteerPivots.push(steerPivot);
      wheelSpinGroups.push(spinGroup);
    }
  }

  return {
    root,
    chassis,
    frontSteerPivots,
    wheelSpinGroups,
    doorPanels,
    brakeMaterial,
    reverseMaterial,
    headlightMaterial,
    leftIndicatorMaterial,
    rightIndicatorMaterial,
    interiorLightMaterial,
    headlightSpot,
    destinationBoards,
    passengerMeshes,
    driverMesh,
    steeringWheel,
    wipers,
    cockpitEyeLocal,
    contactShadow,
    updateDashboard,
  };
}
