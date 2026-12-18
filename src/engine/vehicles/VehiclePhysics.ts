import * as THREE from 'three';
import { TransmissionGear } from '../../types/game';
import { getDriveSurfaceHeight } from '../world/WorldGraph';

export interface MechanicalRig {
  root: THREE.Group;
  chassis: THREE.Group;
  frontSteerPivots: THREE.Group[];
  wheelSpinGroups: THREE.Group[];
  doorPanels: { mesh: THREE.Object3D; closedZ: number; openDir: number; xBase: number }[];
  brakeMaterial: THREE.MeshStandardMaterial;
  reverseMaterial: THREE.MeshStandardMaterial;
  headlightMaterial: THREE.MeshStandardMaterial;
  leftIndicatorMaterial: THREE.MeshStandardMaterial;
  rightIndicatorMaterial: THREE.MeshStandardMaterial;
  interiorLightMaterial: THREE.MeshStandardMaterial;
  headlightSpot?: THREE.SpotLight;
  destinationBoards: THREE.Mesh[];
  passengerMeshes: THREE.Object3D[];
  driverMesh: THREE.Object3D;
  steeringWheel: THREE.Group;
  wipers: { pivot: THREE.Group; baseAngle: number }[];
  cockpitEyeLocal: THREE.Vector3;
  contactShadow: THREE.Mesh;
  updateDashboard?: (
    speedKmh: number,
    gear: TransmissionGear,
    doorsOpen: boolean,
    lightsOn: boolean,
    wipersOn: boolean,
    leftInd: boolean,
    rightInd: boolean,
    nextStop: string
  ) => void;
}

export interface VehicleDynamicState {
  wheelSpin: number;
  steerAngle: number;
  pitch: number;
  pitchVel: number;
  roll: number;
  rollVel: number;
  heave: number;
  heaveVel: number;
  kneelAmount: number;
  doorAmount: number;
  wiperPhase: number;
  prevVelocity: number;
  prevGroundY: number;
}

export function createVehicleDynamicState(): VehicleDynamicState {
  return {
    wheelSpin: 0,
    steerAngle: 0,
    pitch: 0,
    pitchVel: 0,
    roll: 0,
    rollVel: 0,
    heave: 0,
    heaveVel: 0,
    kneelAmount: 0,
    doorAmount: 0,
    wiperPhase: 0,
    prevVelocity: 0,
    prevGroundY: 0,
  };
}

/**
 * Updates Ackermann wheel steering, travel-accurate wheel spin, 4-corner spring-damper
 * suspension (pitch, roll, terrain heave, curbside kneeling), doors, wipers & lights.
 */
export function updateVehicleMechanics(
  rig: MechanicalRig,
  dyn: VehicleDynamicState,
  opts: {
    velocity: number;
    steerInput: number; // -1..1 (positive = left, negative = right)
    gear: TransmissionGear;
    braking: boolean;
    doorsOpen: boolean;
    kneeling: boolean;
    lightsOn: boolean;
    wipersOn: boolean;
    leftIndicator: boolean;
    rightIndicator: boolean;
    hazards: boolean;
    nextStopName?: string;
    wheelbase: number;
    dt: number;
    wheelRadius?: number;
    simTime?: number;
  }
): void {
  const {
    velocity,
    steerInput,
    gear,
    braking,
    doorsOpen,
    kneeling,
    lightsOn,
    wipersOn,
    leftIndicator,
    rightIndicator,
    hazards,
    nextStopName = '',
    wheelbase,
    dt,
    wheelRadius = 0.52,
    simTime = 0,
  } = opts;

  const safeDt = Math.min(dt, 0.05);
  const accel = safeDt > 0.0001 ? (velocity - dyn.prevVelocity) / safeDt : 0;
  dyn.prevVelocity = velocity;

  // 1. Accurate ground-travel wheel spin
  dyn.wheelSpin -= (velocity * safeDt) / wheelRadius;
  for (const w of rig.wheelSpinGroups) {
    w.rotation.x = dyn.wheelSpin;
  }

  // 2. Speed-sensitive Ackermann steering geometry & 3D steering wheel rotation
  const maxSteer = wheelbase < 5 ? 0.58 : 0.46; // Agile mini-bus vs realistic 12m sweep
  const speedDamp = 1 / (1 + Math.abs(velocity) * 0.035);
  const targetSteer = steerInput * maxSteer * speedDamp;
  dyn.steerAngle += (targetSteer - dyn.steerAngle) * Math.min(1, safeDt * 10);

  if (rig.frontSteerPivots.length >= 2) {
    // Inner wheel turns slightly sharper than outer wheel (Ackermann differential)
    const inner = dyn.steerAngle * 1.08;
    const outer = dyn.steerAngle * 0.92;
    rig.frontSteerPivots[0].rotation.y = dyn.steerAngle > 0 ? inner : outer; // Left wheel (-X)
    rig.frontSteerPivots[1].rotation.y = dyn.steerAngle > 0 ? outer : inner; // Right wheel (+X)
  }
  rig.steeringWheel.rotation.z = dyn.steerAngle * 2.6;

  // 3. 4-Corner Spring-Damper Suspension (Pitch, Roll, Terrain Heave)
  const wx = rig.root.position.x;
  const wy = rig.root.position.y;
  const wz = rig.root.position.z;
  const fx = -Math.sin(rig.root.rotation.y);
  const fz = -Math.cos(rig.root.rotation.y);
  const hFront = getDriveSurfaceHeight(wx + fx * wheelbase * 0.5, wz + fz * wheelbase * 0.5, wy);
  const hRear = getDriveSurfaceHeight(wx - fx * wheelbase * 0.5, wz - fz * wheelbase * 0.5, wy);
  const slopePitch = Math.atan2(hFront - hRear, wheelbase);

  const groundY = (hFront + hRear) * 0.5;
  const roadBump = THREE.MathUtils.clamp((groundY - dyn.prevGroundY) * 0.32, -0.06, 0.06);
  dyn.prevGroundY = groundY;

  const targetPitch = slopePitch + THREE.MathUtils.clamp(-accel * 0.0048, -0.038, 0.038);
  const targetRoll = THREE.MathUtils.clamp(steerInput * velocity * 0.0044, -0.054, 0.054);

  const springK = 34;
  const dampC = 11.0;
  dyn.pitchVel += ((targetPitch - dyn.pitch) * springK - dyn.pitchVel * dampC) * safeDt;
  dyn.pitch += dyn.pitchVel * safeDt;

  dyn.rollVel += ((targetRoll - dyn.roll) * springK - dyn.rollVel * dampC) * safeDt;
  dyn.roll += dyn.rollVel * safeDt;

  dyn.heaveVel += ((-roadBump - dyn.heave) * 42 - dyn.heaveVel * 10) * safeDt;
  dyn.heave = THREE.MathUtils.clamp(dyn.heave + dyn.heaveVel * safeDt, -0.09, 0.09);

  // 4. Pneumatic Curbside Kneeling (-0.12m toward +X curbside)
  const targetKneel = kneeling ? 1 : 0;
  dyn.kneelAmount += (targetKneel - dyn.kneelAmount) * Math.min(1, safeDt * 4.5);

  rig.chassis.rotation.x = dyn.pitch;
  rig.chassis.rotation.z = dyn.roll - dyn.kneelAmount * 0.042; // tilts right (+X) down toward curb
  rig.chassis.position.y = dyn.heave - dyn.kneelAmount * 0.12;

  // 5. Dual Pneumatic Doors animation (on +X curbside)
  const targetDoor = doorsOpen ? 1 : 0;
  dyn.doorAmount += (targetDoor - dyn.doorAmount) * Math.min(1, safeDt * 5.5);
  for (const panel of rig.doorPanels) {
    panel.mesh.position.z = panel.closedZ + panel.openDir * dyn.doorAmount * 0.68;
    panel.mesh.position.x = panel.xBase + Math.sin(dyn.doorAmount * Math.PI * 0.5) * 0.1;
  }

  // 6. Windshield wipers
  if (wipersOn) {
    dyn.wiperPhase += safeDt * 4.5;
  } else {
    const mod = dyn.wiperPhase % (Math.PI * 2);
    if (mod > 0.08) {
      dyn.wiperPhase += safeDt * 5.0;
      if (dyn.wiperPhase % (Math.PI * 2) < mod) dyn.wiperPhase = 0;
    } else {
      dyn.wiperPhase = 0;
    }
  }
  const sweep = (1 - Math.cos(dyn.wiperPhase)) * 0.5;
  for (const w of rig.wipers) {
    w.pivot.rotation.z = w.baseAngle + sweep * 1.15;
  }

  // 7. Live Cockpit Dashboard
  const blink = Math.sin(simTime * 7.5) > 0;
  const lActive = (leftIndicator || hazards) && blink;
  const rActive = (rightIndicator || hazards) && blink;

  if (rig.updateDashboard) {
    rig.updateDashboard(
      Math.round(Math.abs(velocity) * 3.6),
      gear,
      doorsOpen,
      lightsOn,
      wipersOn,
      lActive,
      rActive,
      nextStopName
    );
  }

  // 8. Lighting Rig (Headlights, Brake Lights, Reverse Lights, Indicators, Cabin)
  if (braking) {
    rig.brakeMaterial.color.setHex(0xff2b2b);
    rig.brakeMaterial.emissive.setHex(0xff1a1a);
    rig.brakeMaterial.emissiveIntensity = 2.8;
  } else {
    rig.brakeMaterial.color.setHex(0x661010);
    rig.brakeMaterial.emissive.setHex(lightsOn ? 0x991111 : 0x220000);
    rig.brakeMaterial.emissiveIntensity = lightsOn ? 0.95 : 0.1;
  }

  rig.reverseMaterial.emissiveIntensity = gear === 'R' ? 2.4 : 0.05;
  rig.headlightMaterial.emissiveIntensity = lightsOn ? 2.8 : 0.65; // DRLs subtle in Day, bright at Night
  if (rig.headlightSpot) {
    rig.headlightSpot.intensity = lightsOn ? 4.2 : 0;
  }
  rig.interiorLightMaterial.emissiveIntensity = lightsOn || doorsOpen ? 1.3 : 0.15;
  rig.leftIndicatorMaterial.emissiveIntensity = lActive ? 2.5 : 0.08;
  rig.rightIndicatorMaterial.emissiveIntensity = rActive ? 2.5 : 0.08;
}
