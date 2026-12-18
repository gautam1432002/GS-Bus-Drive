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

const CAR_COLORS = ['#c9353f', '#255dc7', '#e8edf2', '#1f262e', '#328557', '#6d28d9', '#0284c7', '#475569'];
const WHEEL_GEO = new THREE.CylinderGeometry(0.36, 0.36, 0.24, 16);
const RIM_GEO = new THREE.CylinderGeometry(0.22, 0.22, 0.26, 12);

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

  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x1a3446,
    transparent: true,
    opacity: 0.62,
    roughness: 0.08,
    clearcoat: 1.0,
  });

  const headlightMat = new THREE.MeshStandardMaterial({
    color: 0xfff8dc,
    emissive: new THREE.Color(0xfff1be),
    emissiveIntensity: 0.45,
  });

  const brakeMat = new THREE.MeshStandardMaterial({
    color: 0x661010,
    emissive: new THREE.Color(0xff1e1e),
    emissiveIntensity: 0.1,
  });

  let width = 1.88;
  let length = 4.4;
  let bodyH = 0.62;
  let cabinH = 0.56;
  let cabinLen = 2.15;

  if (vehicleClass === 'suv') {
    width = 2.04;
    length = 4.65;
    bodyH = 0.74;
    cabinH = 0.72;
    cabinLen = 2.65;
  } else if (vehicleClass === 'hatchback') {
    width = 1.8;
    length = 3.95;
    bodyH = 0.58;
    cabinH = 0.56;
    cabinLen = 2.2;
  } else if (vehicleClass === 'van') {
    width = 2.12;
    length = 5.2;
    bodyH = 0.86;
    cabinH = 1.05;
    cabinLen = 3.7;
  }

  // Contact AO shadow decal
  const ao = new THREE.Mesh(
    new THREE.PlaneGeometry(width * 1.25, length * 1.1),
    MaterialLibrary.getContactShadowMaterial()
  );
  ao.rotation.x = -Math.PI / 2;
  ao.position.y = 0.025;
  root.add(ao);

  // Sculpted extruded lower profile for sleek hood/trunk taper
  const hl = length / 2;
  const shape = new THREE.Shape();
  shape.moveTo(-hl + 0.1, 0.34);
  shape.lineTo(hl - 0.1, 0.34);
  shape.quadraticCurveTo(hl + 0.04, 0.34 + bodyH * 0.6, hl - 0.2, 0.34 + bodyH);
  shape.lineTo(-hl + 0.15, 0.34 + bodyH);
  shape.quadraticCurveTo(-hl - 0.04, 0.34 + bodyH * 0.5, -hl + 0.1, 0.34);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: width - 0.12,
    bevelEnabled: true,
    bevelThickness: 0.05,
    bevelSize: 0.05,
    bevelSegments: 2,
  });
  geo.rotateY(Math.PI / 2);
  geo.translate(-(width - 0.12) / 2, 0, 0);
  const bodyMesh = new THREE.Mesh(geo, bodyMat);
  bodyMesh.castShadow = true;
  bodyMesh.receiveShadow = true;
  chassis.add(bodyMesh);

  const cabin = new THREE.Mesh(
    new THREE.BoxGeometry(width - 0.22, cabinH, cabinLen),
    vehicleClass === 'van' ? bodyMat : glassMat
  );
  cabin.position.set(0, 0.34 + bodyH + cabinH / 2 - 0.04, vehicleClass === 'van' ? 0.35 : 0.22);
  cabin.castShadow = true;
  chassis.add(cabin);

  if (vehicleClass === 'van') {
    const ws = new THREE.Mesh(new THREE.BoxGeometry(width - 0.26, 0.7, 0.1), glassMat);
    ws.position.set(0, 1.55, -1.52);
    chassis.add(ws);
  }

  if (vehicleClass === 'taxi') {
    const sign = new THREE.Mesh(
      new THREE.BoxGeometry(0.62, 0.22, 0.26),
      new THREE.MeshStandardMaterial({
        color: 0xffe066,
        emissive: new THREE.Color(0xffc300),
        emissiveIntensity: 1.4,
      })
    );
    sign.position.set(0, 0.34 + bodyH + cabinH + 0.08, 0.15);
    chassis.add(sign);
  }

  // Headlights & Taillights
  [-1, 1].forEach((s) => {
    const hlMesh = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.14, 0.06), headlightMat);
    hlMesh.position.set(s * (width * 0.34), 0.66, -length / 2 - 0.03);
    chassis.add(hlMesh);

    const tlMesh = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.14, 0.06), brakeMat);
    tlMesh.position.set(s * (width * 0.34), 0.66, length / 2 + 0.03);
    chassis.add(tlMesh);
  });

  // Wheels
  const wheels: THREE.Group[] = [];
  const zOff = length * 0.32;
  for (const sx of [-1, 1]) {
    for (const sz of [-zOff, zOff]) {
      const wg = new THREE.Group();
      const tire = new THREE.Mesh(WHEEL_GEO, tireMat);
      tire.rotation.z = Math.PI / 2;
      const rim = new THREE.Mesh(RIM_GEO, rimMat);
      rim.rotation.z = Math.PI / 2;
      wg.add(tire, rim);
      wg.position.set(sx * (width / 2 - 0.08), 0.36, sz);
      root.add(wg);
      wheels.push(wg);
    }
  }

  return { root, chassis, wheels, brakeMat, headlightMat, vehicleClass, length };
}
