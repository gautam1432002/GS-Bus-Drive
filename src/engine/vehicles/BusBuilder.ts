import * as THREE from 'three';
import { BusArchetype, RimFinish, TransmissionGear } from '../../types/game';
import { MaterialLibrary } from '../materials/MaterialLibrary';
import { MechanicalRig } from './VehiclePhysics';

const DISPLAY_TEXTURE_CACHE = new Map<string, THREE.CanvasTexture>();

export function getDestinationTexture(text: string): THREE.CanvasTexture {
  const existing = DISPLAY_TEXTURE_CACHE.get(text);
  if (existing) return existing;

  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 80;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#06080c';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Subtle LED matrix grid
  ctx.fillStyle = '#121824';
  for (let x = 2; x < canvas.width; x += 6) {
    ctx.fillRect(x, 2, 1, canvas.height - 4);
  }

  ctx.fillStyle = '#ffb703';
  ctx.font = 'bold 36px "Consolas", "Courier New", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, canvas.width / 2, canvas.height / 2 + 1, canvas.width - 24);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.userData = { shared: true };
  DISPLAY_TEXTURE_CACHE.set(text, tex);
  return tex;
}

// Sculpted shared lathe tyre + deep-dish alloy wheel geometries (radius 0.52m so y=0.52 kisses asphalt y=0)
function buildLatheTireGeometry(): THREE.LatheGeometry {
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(0.32, -0.175),
    new THREE.Vector2(0.45, -0.18),
    new THREE.Vector2(0.515, -0.145),
    new THREE.Vector2(0.52, -0.09),
    new THREE.Vector2(0.52, 0.09),
    new THREE.Vector2(0.515, 0.145),
    new THREE.Vector2(0.45, 0.18),
    new THREE.Vector2(0.32, 0.175),
  ];
  const geo = new THREE.LatheGeometry(pts, 28);
  geo.rotateZ(Math.PI / 2); // align axle along X
  return geo;
}

const SHARED_TIRE_LATHE_GEO = buildLatheTireGeometry();
const SHARED_RIM_BARREL_GEO = new THREE.CylinderGeometry(0.33, 0.33, 0.28, 24);
const SHARED_RIM_LIP_GEO = new THREE.TorusGeometry(0.315, 0.028, 10, 24);
const SHARED_HUB_GEO = new THREE.CylinderGeometry(0.115, 0.13, 0.34, 16);
const SHARED_BRAKE_DISC_GEO = new THREE.CylinderGeometry(0.24, 0.24, 0.04, 20);
const SHARED_CALIPER_GEO = new THREE.BoxGeometry(0.06, 0.14, 0.1);
const SHARED_SPOKE_GEO = new THREE.BoxGeometry(0.045, 0.25, 0.06);
const SHARED_LUG_GEO = new THREE.CylinderGeometry(0.015, 0.015, 0.04, 6);
const SHARED_ARCH_FLARE_GEO = new THREE.TorusGeometry(0.64, 0.045, 8, 18, Math.PI);

[
  SHARED_TIRE_LATHE_GEO,
  SHARED_RIM_BARREL_GEO,
  SHARED_RIM_LIP_GEO,
  SHARED_HUB_GEO,
  SHARED_BRAKE_DISC_GEO,
  SHARED_CALIPER_GEO,
  SHARED_SPOKE_GEO,
  SHARED_LUG_GEO,
  SHARED_ARCH_FLARE_GEO,
].forEach((g) => {
  g.userData.shared = true;
});

const BRAKE_DISC_MAT = new THREE.MeshStandardMaterial({
  color: 0x64748b,
  roughness: 0.35,
  metalness: 0.85,
});
BRAKE_DISC_MAT.userData.shared = true;
const CALIPER_MAT = new THREE.MeshStandardMaterial({
  color: 0xdc2626,
  roughness: 0.35,
  metalness: 0.3,
});
CALIPER_MAT.userData.shared = true;

const SKIN_MATS = [0xf1c9a5, 0xc68642, 0x8d5524, 0xe0ac69].map((c) => {
  const m = new THREE.MeshStandardMaterial({ color: c, roughness: 0.78 });
  m.userData.shared = true;
  return m;
});
const CLOTH_MATS = [0xd33f49, 0x2d6cdf, 0x3aa17e, 0xe9b824, 0x7048e8, 0xeeeeee, 0x333a40].map((c) => {
  const m = new THREE.MeshStandardMaterial({ color: c, roughness: 0.85 });
  m.userData.shared = true;
  return m;
});

function createPersonMesh(x: number, y: number, z: number, idx: number): THREE.Group {
  const g = new THREE.Group();
  const torso = new THREE.Mesh(
    new THREE.BoxGeometry(0.42, 0.52, 0.3),
    CLOTH_MATS[idx % CLOTH_MATS.length]
  );
  torso.position.y = y + 0.26;
  const head = new THREE.Mesh(
    new THREE.SphereGeometry(0.17, 12, 10),
    SKIN_MATS[idx % SKIN_MATS.length]
  );
  head.position.y = y + 0.68;
  g.add(torso, head);
  g.position.set(x, 0, z);
  return g;
}

function createWheelAssembly(
  rimMat: THREE.Material,
  tireMat: THREE.Material,
  chromeMat: THREE.Material,
  scaleFactor: number,
  side: -1 | 1
): { steerPivot: THREE.Group; spinGroup: THREE.Group } {
  const steerPivot = new THREE.Group();
  const spinGroup = new THREE.Group();
  spinGroup.scale.setScalar(scaleFactor);

  // Sculpted treaded tyre + sidewall
  const tire = new THREE.Mesh(SHARED_TIRE_LATHE_GEO, tireMat);
  tire.castShadow = true;
  spinGroup.add(tire);

  // Deep-dish barrel + polished outer ring
  const barrel = new THREE.Mesh(SHARED_RIM_BARREL_GEO, rimMat);
  barrel.rotation.z = Math.PI / 2;
  spinGroup.add(barrel);

  const outerRing = new THREE.Mesh(SHARED_RIM_LIP_GEO, chromeMat);
  outerRing.rotation.y = Math.PI / 2;
  outerRing.position.x = side * 0.165;
  spinGroup.add(outerRing);

  // Center hubcap + 6 radial sculpted spokes + lug bolts
  const hub = new THREE.Mesh(SHARED_HUB_GEO, rimMat);
  hub.rotation.z = Math.PI / 2;
  hub.position.x = side * 0.02;
  spinGroup.add(hub);

  const spokeCount = 6;
  for (let i = 0; i < spokeCount; i++) {
    const a = (i / spokeCount) * Math.PI * 2;
    const sp = new THREE.Mesh(SHARED_SPOKE_GEO, rimMat);
    sp.position.set(side * 0.14, Math.cos(a) * 0.19, Math.sin(a) * 0.19);
    sp.rotation.x = a;
    spinGroup.add(sp);

    const lug = new THREE.Mesh(SHARED_LUG_GEO, chromeMat);
    lug.rotation.z = Math.PI / 2;
    lug.position.set(side * 0.175, Math.cos(a) * 0.08, Math.sin(a) * 0.08);
    spinGroup.add(lug);
  }

  // Non-spinning brake disc & red caliper mounted inside steerPivot
  const disc = new THREE.Mesh(SHARED_BRAKE_DISC_GEO, BRAKE_DISC_MAT);
  disc.rotation.z = Math.PI / 2;
  disc.position.x = -side * 0.05;
  disc.scale.setScalar(scaleFactor);
  steerPivot.add(disc);

  const caliper = new THREE.Mesh(SHARED_CALIPER_GEO, CALIPER_MAT);
  caliper.position.set(-side * 0.05 * scaleFactor, 0.14 * scaleFactor, -0.14 * scaleFactor);
  caliper.scale.setScalar(scaleFactor);
  steerPivot.add(caliper);

  steerPivot.add(spinGroup);
  return { steerPivot, spinGroup };
}

/**
 * Builds a high-craft contoured PBR bus (City 12m/12.5m or Intercity Mini-Bus 7.2m/8m)
 * with sculpted extruded side body & wheel-arch cutouts, flush dark-tinted side windows,
 * deep-dish multi-spoke wheels, molded bumpers/louvers/mudflaps, and a crisp 3D cockpit.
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

  // Soft Contact AO Shadow Decal cleanly above asphalt
  const contactShadow = new THREE.Mesh(
    new THREE.PlaneGeometry(W * 1.24, L * 1.08),
    MaterialLibrary.getContactShadowMaterial()
  );
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.y = 0.025;
  root.add(contactShadow);

  // Calibrated PBR Automotive Materials
  const bodyMat = MaterialLibrary.createAutomotivePaint(livery[0]);
  const roofMat = MaterialLibrary.createAutomotivePaint(livery[1]);
  const stripeMat = MaterialLibrary.createAutomotivePaint(livery[2]);
  const darkTrimMat = new THREE.MeshStandardMaterial({ color: 0x151920, roughness: 0.62, metalness: 0.28 });
  const rubberTrimMat = new THREE.MeshStandardMaterial({ color: 0x111418, roughness: 0.88, metalness: 0.05 });
  const floorMat = new THREE.MeshStandardMaterial({ color: 0x262d36, roughness: 0.86 });
  const seatMat = new THREE.MeshStandardMaterial({ color: 0x1e3a5f, roughness: 0.78 });
  const chromeMat = MaterialLibrary.getRimMaterial('chrome');
  const rimMat = MaterialLibrary.getRimMaterial(rimFinish);
  const tireMat = MaterialLibrary.getTireRubberMaterial();

  const glassMat = new THREE.MeshPhysicalMaterial({
    color: archetype.tinted ? 0x0e1d29 : 0x1d3b4f,
    transparent: true,
    opacity: archetype.tinted ? 0.74 : 0.44,
    roughness: 0.05,
    metalness: 0.18,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    depthWrite: false,
    side: THREE.DoubleSide,
    envMapIntensity: 1.85,
  });

  const interiorLightMaterial = new THREE.MeshStandardMaterial({
    color: 0xfff3d4,
    emissive: new THREE.Color(0xffe09c),
    emissiveIntensity: 0.2,
    roughness: 0.35,
    toneMapped: false,
  });
  const headlightMaterial = new THREE.MeshStandardMaterial({
    color: 0xfffdf5,
    emissive: new THREE.Color(0xfff1c4),
    emissiveIntensity: 0.9,
    roughness: 0.1,
    toneMapped: false,
  });
  const brakeMaterial = new THREE.MeshStandardMaterial({
    color: 0x661010,
    emissive: new THREE.Color(0xff1e1e),
    emissiveIntensity: 0.2,
    roughness: 0.2,
    toneMapped: false,
  });
  const reverseMaterial = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    emissive: new THREE.Color(0xffffff),
    emissiveIntensity: 0.08,
    roughness: 0.2,
    toneMapped: false,
  });
  const leftIndicatorMaterial = new THREE.MeshStandardMaterial({
    color: 0xffaa00,
    emissive: new THREE.Color(0xff9900),
    emissiveIntensity: 0.12,
    roughness: 0.2,
    toneMapped: false,
  });
  const rightIndicatorMaterial = new THREE.MeshStandardMaterial({
    color: 0xffaa00,
    emissive: new THREE.Color(0xff9900),
    emissiveIntensity: 0.12,
    roughness: 0.2,
    toneMapped: false,
  });

  const halfL = L / 2;
  const skirtY = 0.34;
  const beltY = 1.48;
  const roofY = H;
  const cabinH = roofY - beltY;
  const zFront = -archetype.wheelbase * 0.52; // negative Z
  const zRear = archetype.wheelbase * 0.48; // positive Z

  // Shape +X maps to -Z after rotateY(Math.PI/2)
  const frontAxleShapeX = -zFront;
  const rearAxleShapeX = -zRear;
  const archR = 0.66 * wheelScale;

  // 1. Contoured Lower Body Panels with REAL Semicircular Wheel-Arch Cutouts (zero z-fighting!)
  const skirtShape = new THREE.Shape();
  skirtShape.moveTo(-halfL + 0.18, skirtY);
  skirtShape.lineTo(rearAxleShapeX - archR, skirtY);
  skirtShape.absarc(rearAxleShapeX, 0.52 * wheelScale, archR, Math.PI, 0, true);
  skirtShape.lineTo(frontAxleShapeX - archR, skirtY);
  skirtShape.absarc(frontAxleShapeX, 0.52 * wheelScale, archR, Math.PI, 0, true);
  skirtShape.lineTo(halfL - 0.14, skirtY);
  skirtShape.quadraticCurveTo(halfL + 0.08, skirtY + 0.35, halfL - 0.08, beltY);
  skirtShape.lineTo(-halfL + 0.18, beltY);
  skirtShape.quadraticCurveTo(-halfL - 0.06, 0.92, -halfL + 0.18, skirtY);

  const lowerExtrude = new THREE.ExtrudeGeometry(skirtShape, {
    depth: W - 0.14,
    bevelEnabled: true,
    bevelThickness: 0.065,
    bevelSize: 0.055,
    bevelSegments: 3,
    curveSegments: 14,
  });
  lowerExtrude.rotateY(Math.PI / 2);
  lowerExtrude.translate(-(W - 0.14) / 2, 0, 0);
  const bodyMesh = new THREE.Mesh(lowerExtrude, bodyMat);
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

  // Floor deck, recessed wheelhouse liners, outer eyebrow flares, and rear mudflaps
  addBox(W - 0.54, 0.14, L - 0.6, floorMat, 0, 0.84, 0);
  addBox(W - 0.64, 0.42, L - 0.8, rubberTrimMat, 0, 0.62, 0, false); // Dark inner wheelhouse tub

  // Metallic accent stripe cleanly outboard of lower body
  addBox(W + 0.015, 0.11, L - 0.34, stripeMat, 0, beltY - 0.09, 0, false);

  // Molded Front & Rear Bumpers + License Plates
  addBox(W + 0.04, 0.23, 0.28, darkTrimMat, 0, 0.44, -halfL - 0.05);
  addBox(W + 0.04, 0.25, 0.28, darkTrimMat, 0, 0.44, halfL + 0.05);
  const plateMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.4 });
  addBox(0.48, 0.12, 0.03, plateMat, 0, 0.46, -halfL - 0.19, false);
  addBox(0.48, 0.12, 0.03, plateMat, 0, 0.48, halfL + 0.19, false);

  // Side engine cooling louver grilles (rear left & right)
  for (const side of [-1, 1]) {
    addBox(0.04, 0.52, 0.95, darkTrimMat, side * (W / 2 - 0.01), 0.96, halfL - 1.15, false);
    for (let g = 0; g < 4; g++) {
      addBox(0.05, 0.04, 0.82, chromeMat, side * (W / 2), 0.78 + g * 0.11, halfL - 1.15, false);
    }
  }

  // 2. Sculpted Roof Shell with Curved Front Aero Brow & Low-Profile HVAC Pod
  const roofShape = new THREE.Shape();
  roofShape.moveTo(-halfL + 0.24, roofY - 0.24);
  roofShape.lineTo(halfL - 0.45, roofY - 0.24);
  roofShape.quadraticCurveTo(halfL - 0.04, roofY - 0.22, halfL - 0.14, roofY - 0.02);
  roofShape.quadraticCurveTo(halfL - 0.28, roofY + 0.05, halfL - 0.65, roofY + 0.04);
  roofShape.lineTo(-halfL + 0.42, roofY + 0.04);
  roofShape.quadraticCurveTo(-halfL + 0.08, roofY - 0.04, -halfL + 0.24, roofY - 0.24);

  const roofExtrude = new THREE.ExtrudeGeometry(roofShape, {
    depth: W - 0.18,
    bevelEnabled: true,
    bevelThickness: 0.065,
    bevelSize: 0.055,
    bevelSegments: 3,
    curveSegments: 10,
  });
  roofExtrude.rotateY(Math.PI / 2);
  roofExtrude.translate(-(W - 0.18) / 2, 0, 0);
  const roofMesh = new THREE.Mesh(roofExtrude, roofMat);
  roofMesh.castShadow = true;
  chassis.add(roofMesh);

  // Sleek tapered HVAC pod & roof rails
  addBox(W * 0.56, 0.2, L * 0.3, roofMat, 0, roofY + 0.14, L * 0.06);
  addBox(W * 0.42, 0.07, L * 0.24, darkTrimMat, 0, roofY + 0.25, L * 0.06, false);
  [-1, 1].forEach((s) => {
    addBox(0.06, 0.05, L - 1.5, chromeMat, s * (W * 0.42), roofY + 0.07, 0, false);
  });
  // Interior ceiling warm LED strip
  addBox(0.45, 0.04, L - 1.8, interiorLightMaterial, 0, roofY - 0.27, 0, false);

  // 3. Flush Recessed Side Windows + Distinct Structural Body Pillars (NO Giant Box Overlap!)
  const glassY = beltY + cabinH * 0.43;
  const glassH = cabinH * 0.8;
  const winLen = L - 0.85;

  // Left & Right thin side glazing planes recessed cleanly inside pillars
  [-1, 1].forEach((side) => {
    const sideGlass = new THREE.Mesh(new THREE.PlaneGeometry(winLen, glassH), glassMat);
    sideGlass.rotation.y = side > 0 ? Math.PI / 2 : -Math.PI / 2;
    sideGlass.position.set(side * (W / 2 - 0.045), glassY, 0.1);
    chassis.add(sideGlass);

    // Solid rear D-pillar corner body panel
    addBox(0.11, glassH + 0.16, 0.58, bodyMat, side * (W / 2 - 0.04), glassY, halfL - 0.34);
    // Upper header rail & lower belt rubber seal
    addBox(0.09, 0.09, winLen + 0.2, darkTrimMat, side * (W / 2 - 0.03), roofY - 0.22, 0.05, false);
    addBox(0.09, 0.07, winLen + 0.2, rubberTrimMat, side * (W / 2 - 0.03), beltY + 0.04, 0.05, false);
  });

  // Structural B/C window mullions outboard of side glass
  for (let z = -halfL + 1.55; z < halfL - 0.7; z += 2.1) {
    addBox(0.07, glassH + 0.06, 0.1, darkTrimMat, -W / 2 + 0.025, glassY, z, false);
    addBox(0.07, glassH + 0.06, 0.1, darkTrimMat, W / 2 - 0.025, glassY, z, false);
  }

  // Front A-pillars & Raked Panoramic Windshield
  [-1, 1].forEach((side) => {
    const ap = addBox(0.11, glassH + 0.14, 0.15, darkTrimMat, side * (W / 2 - 0.045), glassY, -halfL + 0.24);
    ap.rotation.x = 0.15;
  });
  const frontWs = new THREE.Mesh(new THREE.PlaneGeometry(W - 0.2, glassH + 0.06), glassMat);
  frontWs.position.set(0, glassY, -halfL + 0.12);
  frontWs.rotation.x = -0.15;
  chassis.add(frontWs);

  // Rear Upper Mask + Inset Rear Window
  const rearUpper = addBox(W - 0.16, glassH * 0.88, 0.1, bodyMat, 0, glassY - 0.05, halfL - 0.09);
  rearUpper.visible = false; // Replaced by framed rear glass + upper cowl
  addBox(W - 0.2, 0.22, 0.14, bodyMat, 0, beltY + 0.1, halfL - 0.1, false);
  const rearGlass = new THREE.Mesh(new THREE.PlaneGeometry(W - 0.44, glassH * 0.65), glassMat);
  rearGlass.rotation.y = Math.PI;
  rearGlass.position.set(0, glassY - 0.02, halfL - 0.06);
  chassis.add(rearGlass);

  // Front grille slats & chrome badge
  addBox(W * 0.54, 0.34, 0.06, darkTrimMat, 0, 0.88, -halfL - 0.04, false);
  for (let gx = -0.35; gx <= 0.35; gx += 0.35) {
    addBox(0.28, 0.03, 0.07, chromeMat, gx, 0.94, -halfL - 0.05, false);
  }
  addBox(0.46, 0.1, 0.07, chromeMat, 0, 1.24, -halfL - 0.04, false);

  // 4. Side Wing Mirrors (reflective) & Interior Mirror
  const mirrorGlassMat = new THREE.MeshStandardMaterial({
    color: 0xe0f2fe,
    roughness: 0.04,
    metalness: 0.96,
    envMapIntensity: 1.9,
  });
  [-1, 1].forEach((side) => {
    addBox(0.42, 0.045, 0.045, darkTrimMat, side * (W / 2 + 0.2), 2.18, -halfL + 0.58, false);
    const housing = addBox(0.1, 0.42, 0.16, darkTrimMat, side * (W / 2 + 0.42), 2.08, -halfL + 0.58, false);
    housing.rotation.y = side * -0.24;
    const face = addBox(0.075, 0.36, 0.03, mirrorGlassMat, side * (W / 2 + 0.42), 2.08, -halfL + 0.66, false);
    face.rotation.y = side * -0.24;
  });
  addBox(0.32, 0.09, 0.04, mirrorGlassMat, -0.22, 2.46, -halfL + 0.3, false);

  // 5. Twin Windshield Wipers
  const wipers: { pivot: THREE.Group; baseAngle: number }[] = [];
  [-0.45, 0.45].forEach((wx) => {
    const pivot = new THREE.Group();
    pivot.position.set(wx, beltY + 0.04, -halfL + 0.05);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.72, 0.035), darkTrimMat);
    arm.position.y = 0.36;
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.56, 0.04), rubberTrimMat);
    blade.position.set(0.03, 0.48, -0.01);
    pivot.add(arm, blade);
    const baseAngle = -0.95;
    pivot.rotation.z = baseAngle;
    chassis.add(pivot);
    wipers.push({ pivot, baseAngle });
  });

  // 6. Full Lighting Rig (toneMapped=false emissives + DRL light bars + side amber markers)
  [-1, 1].forEach((side) => {
    // Headlight housing + lens + LED DRL strip
    addBox(0.52, 0.22, 0.06, darkTrimMat, side * (W * 0.35), 0.86, -halfL - 0.03, false);
    addBox(0.44, 0.12, 0.07, headlightMaterial, side * (W * 0.35), 0.87, -halfL - 0.05, false);
    addBox(0.46, 0.035, 0.07, headlightMaterial, side * (W * 0.35), 0.77, -halfL - 0.05, false);
    // Tail lights + brake + reverse
    addBox(0.46, 0.34, 0.05, darkTrimMat, side * (W * 0.36), 0.96, halfL + 0.02, false);
    addBox(0.38, 0.16, 0.07, brakeMaterial, side * (W * 0.36), 1.02, halfL + 0.04, false);
    addBox(0.22, 0.1, 0.07, reverseMaterial, side * (W * 0.22), 0.84, halfL + 0.04, false);

    const indMat = side < 0 ? leftIndicatorMaterial : rightIndicatorMaterial;
    addBox(0.18, 0.13, 0.08, indMat, side * (W * 0.45), 0.86, -halfL - 0.04, false);
    addBox(0.18, 0.13, 0.08, indMat, side * (W * 0.45), 1.02, halfL + 0.04, false);

    // Side amber skirt marker lamps
    for (const mz of [-halfL + 1.2, 0, halfL - 1.2]) {
      addBox(0.03, 0.06, 0.16, indMat, side * (W / 2), 0.56, mz, false);
    }
  });

  let headlightSpot: THREE.SpotLight | undefined;
  if (withHeadlightSpot) {
    headlightSpot = new THREE.SpotLight(0xfff1c4, 0, 72, 0.58, 0.55, 1.1);
    headlightSpot.position.set(0, 1.25, -halfL - 0.2);
    const spotTarget = new THREE.Object3D();
    spotTarget.position.set(0, 0.15, -halfL - 26);
    chassis.add(spotTarget);
    headlightSpot.target = spotTarget;
    chassis.add(headlightSpot);
  }

  // 7. LED Matrix Destination Boards (Front & Rear)
  const dispTex = getDestinationTexture(displayText);
  const destinationBoards: THREE.Mesh[] = [];
  const boardPos: [number, number, number, number][] = [
    [0, H - 0.22, -halfL + 0.14, 0],
    [0, H - 0.22, halfL - 0.01, Math.PI],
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
  const xBase = W / 2 - 0.01;

  for (const dz of doorPositions) {
    for (const [offset, dir] of [
      [-0.28, -1],
      [0.28, 1],
    ] as [number, number][]) {
      const leaf = new THREE.Group();
      const frame = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.78, 0.54), darkTrimMat);
      const pane = new THREE.Mesh(new THREE.BoxGeometry(0.07, 1.32, 0.4), glassMat);
      pane.position.y = 0.14;
      leaf.add(frame, pane);
      leaf.position.set(xBase, 1.44, dz + offset);
      chassis.add(leaf);
      doorPanels.push({ mesh: leaf, closedZ: dz + offset, openDir: dir, xBase });
    }
  }

  // 9. Detailed Left-Hand Drive 3D Cockpit (Sculpted Cowling, High-Res 512x224 LCD, Ergonomic Seat, Grab Poles)
  const driverX = -W * 0.28;
  const driverMesh = createPersonMesh(driverX, 1.0, -halfL + 1.15, 5);
  chassis.add(driverMesh);

  // Driver seat cushion, backrest & headrest
  addBox(0.56, 0.14, 0.52, seatMat, driverX, 1.0, -halfL + 1.14, false);
  addBox(0.54, 0.64, 0.12, seatMat, driverX, 1.38, -halfL + 1.38, false);
  addBox(0.28, 0.22, 0.09, seatMat, driverX, 1.82, -halfL + 1.39, false);

  // Sculpted dashboard console & anti-glare instrument hood
  addBox(1.06, 0.42, 0.52, darkTrimMat, driverX, 1.28, -halfL + 0.48, false);
  addBox(0.66, 0.06, 0.22, rubberTrimMat, driverX, 1.66, -halfL + 0.56, false);

  const dashCanvas = document.createElement('canvas');
  dashCanvas.width = 512;
  dashCanvas.height = 224;
  const dashCtx = dashCanvas.getContext('2d')!;
  const dashTex = new THREE.CanvasTexture(dashCanvas);
  dashTex.colorSpace = THREE.SRGBColorSpace;
  dashTex.anisotropy = 4;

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

    dashCtx.fillStyle = '#050810';
    dashCtx.fillRect(0, 0, 512, 224);
    dashCtx.strokeStyle = '#1e293b';
    dashCtx.lineWidth = 5;
    dashCtx.strokeRect(4, 4, 504, 216);

    // Speed & Gear readout
    dashCtx.fillStyle = '#38bdf8';
    dashCtx.font = 'bold 84px monospace';
    dashCtx.textAlign = 'left';
    dashCtx.fillText(String(speedKmh).padStart(3, '0'), 28, 96);
    dashCtx.fillStyle = '#94a3b8';
    dashCtx.font = 'bold 24px sans-serif';
    dashCtx.fillText('KM/H', 32, 130);

    dashCtx.fillStyle = gear === 'R' ? '#f87171' : gear === 'N' ? '#fbbf24' : '#4ade80';
    dashCtx.font = 'bold 56px monospace';
    dashCtx.fillText(gear, 236, 96);

    // Indicators
    dashCtx.fillStyle = leftInd ? '#4ade80' : '#1e293b';
    dashCtx.font = 'bold 34px sans-serif';
    dashCtx.fillText('◀', 222, 142);
    dashCtx.fillStyle = rightInd ? '#4ade80' : '#1e293b';
    dashCtx.fillText('▶', 266, 142);

    // RPM / Speed bar
    dashCtx.fillStyle = '#1e293b';
    dashCtx.fillRect(28, 160, 280, 16);
    const ratio = Math.min(1, speedKmh / 90);
    dashCtx.fillStyle = ratio > 0.78 ? '#f59e0b' : '#22d3ee';
    dashCtx.fillRect(28, 160, Math.round(280 * ratio), 16);

    const pill = (x: number, y: number, label: string, on: boolean, onCol: string) => {
      dashCtx.fillStyle = on ? onCol : '#1e293b';
      dashCtx.fillRect(x, y, 152, 44);
      dashCtx.fillStyle = on ? '#090d16' : '#64748b';
      dashCtx.font = 'bold 22px sans-serif';
      dashCtx.textAlign = 'center';
      dashCtx.fillText(label, x + 76, y + 30);
    };
    pill(336, 24, 'DOORS', doorsOpen, '#38bdf8');
    pill(336, 80, 'LIGHTS', lightsOn, '#fde047');
    pill(336, 136, 'WIPERS', wipersOn, '#4ade80');

    if (nextStop) {
      dashCtx.fillStyle = '#fbbf24';
      dashCtx.font = 'bold 21px sans-serif';
      dashCtx.textAlign = 'left';
      dashCtx.fillText(nextStop.slice(0, 26), 28, 204);
    }
    dashTex.needsUpdate = true;
  };
  updateDashboard(0, 'D', false, false, false, false, false, '');

  const dashScreen = new THREE.Mesh(
    new THREE.PlaneGeometry(0.58, 0.25),
    new THREE.MeshBasicMaterial({ map: dashTex, toneMapped: false })
  );
  dashScreen.position.set(driverX, 1.52, -halfL + 0.61);
  dashScreen.rotation.x = -0.36;
  chassis.add(dashScreen);

  // Tilted Steering Column + 3-Spoke 3D Steering Wheel
  const steerCol = new THREE.Group();
  steerCol.position.set(driverX, 1.5, -halfL + 0.78);
  steerCol.rotation.x = -0.68;
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.038, 0.3, 12), darkTrimMat);
  shaft.rotation.x = Math.PI / 2;
  shaft.position.z = -0.15;
  steerCol.add(shaft);

  const steeringWheel = new THREE.Group();
  const wRim = new THREE.Mesh(new THREE.TorusGeometry(0.215, 0.024, 12, 28), rubberTrimMat);
  const wHub = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.056, 0.042, 16), stripeMat);
  wHub.rotation.x = Math.PI / 2;
  const spL = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.032, 0.02), darkTrimMat);
  spL.position.x = -0.11;
  const spR = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.032, 0.02), darkTrimMat);
  spR.position.x = 0.11;
  const spB = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.19, 0.02), darkTrimMat);
  spB.position.y = -0.11;
  steeringWheel.add(wRim, wHub, spL, spR, spB);
  steerCol.add(steeringWheel);
  chassis.add(steerCol);

  const cockpitEyeLocal = new THREE.Vector3(driverX, 2.02, -halfL + 1.08);

  // Interior passenger seats, vertical & overhead chrome grab rails, and passenger slots
  const passengerMeshes: THREE.Object3D[] = [];
  const pCount = isMini ? 6 : 12;
  [-0.55, 0.55].forEach((rx) => {
    addBox(0.03, 0.03, L - 2.6, chromeMat, rx * W * 0.45, roofY - 0.52, 0.4, false);
  });

  for (let i = 0; i < pCount; i++) {
    const rowIdx = Math.floor(i / 2);
    const px = (i % 2 === 0 ? -1 : 1) * (W * 0.27);
    const pz = -halfL + 2.6 + rowIdx * ((L - 4.4) / Math.max(2, pCount / 2 - 1));

    // Seat frame
    addBox(0.46, 0.1, 0.44, seatMat, px, 0.98, pz, false);
    addBox(0.44, 0.56, 0.09, seatMat, px, 1.28, pz + 0.2, false);

    const person = createPersonMesh(px, 1.02, pz, i);
    person.visible = false;
    chassis.add(person);
    passengerMeshes.push(person);

    if (i % 4 === 0) {
      addBox(0.036, cabinH + 0.26, 0.036, chromeMat, px * 0.58, 1.88, pz, false);
    }
  }

  // 10. Sculpted Wheel Eyebrow Flares, Mudflaps & Multi-Piece Deep-Dish Wheel Rigs
  const frontSteerPivots: THREE.Group[] = [];
  const wheelSpinGroups: THREE.Group[] = [];

  for (const [zPos, isFront] of [
    [zFront, true],
    [zRear, false],
  ] as [number, boolean][]) {
    // Left (-X) then Right (+X) so frontSteerPivots[0] = Left, [1] = Right for Ackermann
    for (const side of [-1, 1] as const) {
      // Sculpted rubber arch flare eyebrow on chassis
      const flare = new THREE.Mesh(SHARED_ARCH_FLARE_GEO, rubberTrimMat);
      flare.rotation.y = Math.PI / 2;
      flare.scale.setScalar(wheelScale);
      flare.position.set(side * (W / 2 - 0.03), 0.52 * wheelScale, zPos);
      chassis.add(flare);

      // Hanging rubber mudflap behind each wheel
      addBox(
        0.34 * wheelScale,
        0.34 * wheelScale,
        0.04,
        rubberTrimMat,
        side * (W / 2 - 0.2),
        0.28 * wheelScale,
        zPos + 0.68 * wheelScale,
        false
      );

      const { steerPivot, spinGroup } = createWheelAssembly(rimMat, tireMat, chromeMat, wheelScale, side);
      steerPivot.position.set(side * (W / 2 - 0.14), 0.52 * wheelScale, zPos);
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
