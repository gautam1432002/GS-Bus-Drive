import * as THREE from 'three';
import { MaterialLibrary } from '../materials/MaterialLibrary';

export type TrafficVehicleClass = 'sedan' | 'suv' | 'hatchback' | 'van' | 'taxi';

export interface TrafficCarRig {
  root: THREE.Group;
  chassis: THREE.Group;
  wheels: THREE.Group[];
  brakeMat: THREE.MeshStandardMaterial;
  headlightMat: THREE.MeshStandardMaterial;
  vehicleClass: TrafficVehicleClass;
  length: number;
}

const CAR_COLORS = ['#b92b35', '#1d4ed8', '#e2e8f0', '#1e242b', '#227248', '#6d28d9', '#0284c7', '#475569'];

function buildCarTireGeo(): THREE.LatheGeometry {
  const pts = [
    new THREE.Vector2(0.22, -0.12),
    new THREE.Vector2(0.32, -0.125),
    new THREE.Vector2(0.358, -0.095),
    new THREE.Vector2(0.36, 0.095),
    new THREE.Vector2(0.32, 0.125),
    new THREE.Vector2(0.22, 0.12),
  ];
  const geo = new THREE.LatheGeometry(pts, 20);
  geo.rotateZ(Math.PI / 2);
  return geo;
}

const CAR_TIRE_GEO = buildCarTireGeo();
const CAR_RIM_GEO = new THREE.CylinderGeometry(0.225, 0.225, 0.2, 16);
const CAR_SPOKE_GEO = new THREE.BoxGeometry(0.035, 0.36, 0.045);
CAR_TIRE_GEO.userData.shared = true;
CAR_RIM_GEO.userData.shared = true;
CAR_SPOKE_GEO.userData.shared = true;

export function buildTrafficVehicle(vehicleClass: TrafficVehicleClass, seedIdx: number): TrafficCarRig {
  const root = new THREE.Group();
  const chassis = new THREE.Group();
  root.add(chassis);

  const colorHex =
    vehicleClass === 'taxi'
      ? '#eab308'
      : vehicleClass === 'van'
      ? '#f1f5f9'
      : CAR_COLORS[seedIdx % CAR_COLORS.length];

  const bodyMat = MaterialLibrary.createAutomotivePaint(colorHex);
  const tireMat = MaterialLibrary.getTireRubberMaterial();
  const rimMat = MaterialLibrary.getRimMaterial('silver');
  const darkTrimMat = new THREE.MeshStandardMaterial({ color: 0x15181e, roughness: 0.65, metalness: 0.25 });

  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x0e1d29,
    transparent: true,
    opacity: 0.78,
    roughness: 0.06,
    metalness: 0.2,
    clearcoat: 1.0,
    envMapIntensity: 1.75,
  });

  const headlightMat = new THREE.MeshStandardMaterial({
    color: 0xfff8dc,
    emissive: new THREE.Color(0xfff1be),
    emissiveIntensity: 0.65,
    toneMapped: false,
  });

  const brakeMat = new THREE.MeshStandardMaterial({
    color: 0x661010,
    emissive: new THREE.Color(0xff1e1e),
    emissiveIntensity: 0.16,
    toneMapped: false,
  });

  let width = 1.88;
  let length = 4.45;
  let hoodY = 0.86;
  let roofY = 1.44;
  let rearDeckY = 0.94;

  if (vehicleClass === 'suv') {
    width = 2.04;
    length = 4.65;
    hoodY = 1.02;
    roofY = 1.72;
    rearDeckY = 1.62;
  } else if (vehicleClass === 'hatchback') {
    width = 1.82;
    length = 3.98;
    hoodY = 0.84;
    roofY = 1.46;
    rearDeckY = 1.38;
  } else if (vehicleClass === 'van') {
    width = 2.12;
    length = 5.2;
    hoodY = 1.1;
    roofY = 2.18;
    rearDeckY = 2.12;
  }

  // Grounded Contact AO Shadow
  const ao = new THREE.Mesh(
    new THREE.PlaneGeometry(width * 1.25, length * 1.1),
    MaterialLibrary.getContactShadowMaterial()
  );
  ao.rotation.x = -Math.PI / 2;
  ao.position.y = 0.025;
  root.add(ao);

  const hl = length / 2;
  const zFront = -length * 0.32;
  const zRear = length * 0.32;
  // rotateY(Math.PI/2) maps shape +X -> -Z (front nose)
  const fxAx = -zFront;
  const rxAx = -zRear;

  // Full contoured side-profile ExtrudeGeometry with wheel-arch cutouts & sloped windshield/rear
  const profile = new THREE.Shape();
  profile.moveTo(-hl + 0.14, 0.28);
  profile.lineTo(rxAx - 0.42, 0.28);
  profile.absarc(rxAx, 0.36, 0.42, Math.PI, 0, true);
  profile.lineTo(fxAx - 0.42, 0.28);
  profile.absarc(fxAx, 0.36, 0.42, Math.PI, 0, true);
  profile.lineTo(hl - 0.12, 0.28);
  // Front bumper + hood + sloped windshield + roof + rear deck
  profile.quadraticCurveTo(hl + 0.05, hoodY * 0.65, hl - 0.14, hoodY);
  profile.lineTo(hl - (vehicleClass === 'van' ? 0.72 : 1.18), hoodY + 0.05);
  profile.lineTo(hl - (vehicleClass === 'van' ? 1.18 : 1.9), roofY);
  profile.lineTo(-hl + (vehicleClass === 'sedan' || vehicleClass === 'taxi' ? 1.15 : 0.42), roofY);
  if (vehicleClass === 'sedan' || vehicleClass === 'taxi') {
    profile.lineTo(-hl + 0.48, rearDeckY);
    profile.lineTo(-hl + 0.06, rearDeckY - 0.04);
  } else {
    profile.lineTo(-hl + 0.1, rearDeckY);
  }
  profile.quadraticCurveTo(-hl - 0.04, 0.58, -hl + 0.14, 0.28);

  const bodyGeo = new THREE.ExtrudeGeometry(profile, {
    depth: width - 0.14,
    bevelEnabled: true,
    bevelThickness: 0.065,
    bevelSize: 0.055,
    bevelSegments: 3,
    curveSegments: 10,
  });
  bodyGeo.rotateY(Math.PI / 2);
  bodyGeo.translate(-(width - 0.14) / 2, 0, 0);
  const bodyMesh = new THREE.Mesh(bodyGeo, bodyMat);
  bodyMesh.castShadow = true;
  bodyMesh.receiveShadow = true;
  chassis.add(bodyMesh);

  // Dark inner underbody & wheelhouse liner
  const liner = new THREE.Mesh(new THREE.BoxGeometry(width - 0.48, 0.34, length - 0.6), darkTrimMat);
  liner.position.set(0, 0.48, 0);
  chassis.add(liner);

  // Sloped windshield, rear glass & recessed side greenhouse glazing
  const ws = new THREE.Mesh(
    new THREE.PlaneGeometry(width - 0.32, vehicleClass === 'van' ? 0.85 : 0.72),
    glassMat
  );
  ws.position.set(0, (hoodY + roofY) * 0.5 + 0.03, -(hl - (vehicleClass === 'van' ? 0.94 : 1.52)));
  ws.rotation.x = -(vehicleClass === 'van' ? 0.46 : 0.72);
  chassis.add(ws);

  const glassH = roofY - hoodY - 0.06;
  const sideLen = vehicleClass === 'van' ? length * 0.3 : length * 0.46;
  const sideZ = vehicleClass === 'van' ? -length * 0.2 : 0.12;
  [-1, 1].forEach((side) => {
    const sg = new THREE.Mesh(new THREE.PlaneGeometry(sideLen, glassH), glassMat);
    sg.rotation.y = side > 0 ? Math.PI / 2 : -Math.PI / 2;
    sg.position.set(side * (width / 2 - 0.006), hoodY + glassH * 0.48, sideZ);
    chassis.add(sg);

    // Side mirrors
    const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.09, 0.12), darkTrimMat);
    mirror.position.set(side * (width / 2 + 0.06), hoodY + 0.1, -(hl - 1.4));
    chassis.add(mirror);
  });

  // Front grille, lower bumpers & license plates
  const grille = new THREE.Mesh(new THREE.BoxGeometry(width * 0.44, 0.2, 0.06), darkTrimMat);
  grille.position.set(0, hoodY - 0.24, -hl - 0.03);
  chassis.add(grille);

  const fBumper = new THREE.Mesh(new THREE.BoxGeometry(width + 0.02, 0.16, 0.18), darkTrimMat);
  fBumper.position.set(0, 0.36, -hl - 0.02);
  const rBumper = new THREE.Mesh(new THREE.BoxGeometry(width + 0.02, 0.16, 0.18), darkTrimMat);
  rBumper.position.set(0, 0.36, hl + 0.02);
  chassis.add(fBumper, rBumper);

  if (vehicleClass === 'suv') {
    [-1, 1].forEach((s) => {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.06, 2.0), darkTrimMat);
      rail.position.set(s * (width * 0.34), roofY + 0.08, 0.25);
      chassis.add(rail);
    });
  }

  if (vehicleClass === 'taxi') {
    const sign = new THREE.Mesh(
      new THREE.BoxGeometry(0.62, 0.2, 0.26),
      new THREE.MeshStandardMaterial({
        color: 0xffe066,
        emissive: new THREE.Color(0xffc300),
        emissiveIntensity: 1.8,
        toneMapped: false,
      })
    );
    sign.position.set(0, roofY + 0.15, 0.15);
    chassis.add(sign);
  }

  // Headlights & Taillights
  [-1, 1].forEach((s) => {
    const hlMesh = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.13, 0.06), headlightMat);
    hlMesh.position.set(s * (width * 0.35), hoodY - 0.18, -hl - 0.03);
    chassis.add(hlMesh);

    const tlMesh = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.13, 0.06), brakeMat);
    tlMesh.position.set(s * (width * 0.35), 0.72, hl + 0.03);
    chassis.add(tlMesh);
  });

  // Sculpted 5-Spoke Alloy Wheels (bottom kisses y=0 cleanly)
  const wheels: THREE.Group[] = [];
  for (const sx of [-1, 1] as const) {
    for (const sz of [zFront, zRear]) {
      const wg = new THREE.Group();
      const tire = new THREE.Mesh(CAR_TIRE_GEO, tireMat);
      const rim = new THREE.Mesh(CAR_RIM_GEO, rimMat);
      rim.rotation.z = Math.PI / 2;
      wg.add(tire, rim);

      for (let i = 0; i < 3; i++) {
        const sp = new THREE.Mesh(CAR_SPOKE_GEO, rimMat);
        sp.position.x = sx * 0.09;
        sp.rotation.x = (i * Math.PI) / 3;
        wg.add(sp);
      }
      wg.position.set(sx * (width / 2 - 0.1), 0.36, sz);
      root.add(wg);
      wheels.push(wg);
    }
  }

  return { root, chassis, wheels, brakeMat, headlightMat, vehicleClass, length };
}
