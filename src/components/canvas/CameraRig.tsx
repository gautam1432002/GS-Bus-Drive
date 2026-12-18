import React, { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import gsap from 'gsap';
import { CAMERA_ZOOM_RANGES } from '../../store/constants';
import { useGameStore } from '../../store/useGameStore';
import { MechanicalRig } from '../../engine/vehicles/VehiclePhysics';
import { Terrain } from '../../engine/world/TerrainBuilder';
import { WORLD_NODES } from '../../engine/world/WorldGraph';

export interface TargetBusInfo {
  x: number;
  y: number;
  z: number;
  rotY: number;
  v: number;
  steer: number;
  inBusBay: boolean;
  isHalted: boolean;
  rig?: MechanicalRig;
}

interface CameraRigProps {
  getTargetBus: () => TargetBusInfo | null;
  keysRef: React.MutableRefObject<Record<string, boolean>>;
  lookTargetOut: THREE.Vector3;
}

/**
 * Exact 6-Mode GSAP-Smoothed Camera System:
 * 0 (Key 1): Default Camera
 * 1 (Key 2): 360-Degree Follow Camera
 * 2 (Key 3): Interior Cockpit Camera
 * 3 (Key 4): Rear / Reverse Camera
 * 4 (Key 5): Smart Context-Aware Camera
 * 5 (Key 6): Free Camera / Bird's-Eye View
 */
export const CameraRig: React.FC<CameraRigProps> = ({ getTargetBus, keysRef, lookTargetOut }) => {
  const { camera, gl } = useThree();
  const cameraMode = useGameStore((s) => s.cameraMode);
  const freeJumpTarget = useGameStore((s) => s.freeJumpTarget);

  const zoomRef = useRef(1);
  const transitionBoost = useRef({ factor: 1 });
  const orbit360 = useRef({ yaw: 0.45, pitch: 0.32 });
  const cockpitLookYaw = useRef(0);
  const desiredPos = useRef(new THREE.Vector3(0, 60, 120));
  const desiredLook = useRef(new THREE.Vector3(0, 0, 0));
  const currentLook = useRef(new THREE.Vector3(0, 0, 0));
  const prevDriverMeshRef = useRef<THREE.Object3D | null>(null);
  const smartCtxRef = useRef('Urban Cruise');

  const freeCam = useRef({
    yaw: 0.75,
    pitch: 0.52,
    dist: 260,
    target: new THREE.Vector3(0, 4, 0),
  });

  // Handle Free-Camera quick jumps (Downtown, Squares, Terminals, Villages)
  useEffect(() => {
    if (!freeJumpTarget) return;
    freeCam.current.target.set(freeJumpTarget.x, freeJumpTarget.y, freeJumpTarget.z);
    freeCam.current.dist = Math.max(40, freeJumpTarget.radius * 1.45);
    zoomRef.current = 1;
    useGameStore.getState().jumpFreeCameraTo(null);
  }, [freeJumpTarget]);

  const prevModeRef = useRef(cameraMode);
  useEffect(() => {
    const prevMode = prevModeRef.current;
    prevModeRef.current = cameraMode;

    if (cameraMode === 5 && prevMode !== 5) {
      const v = camera.position.clone().sub(currentLook.current);
      const d = Math.max(25, v.length());
      freeCam.current.dist = d;
      freeCam.current.target.copy(currentLook.current);
      freeCam.current.yaw = Math.atan2(v.x, v.z);
      freeCam.current.pitch = Math.asin(THREE.MathUtils.clamp(v.y / d, 0.05, 1));
    }

    zoomRef.current = 1;
    cockpitLookYaw.current = 0;

    transitionBoost.current.factor = 0.25;
    gsap.to(transitionBoost.current, {
      factor: 1,
      duration: 0.6,
      ease: 'power3.out',
    });
  }, [cameraMode, camera]);

  useEffect(() => {
    const dom = gl.domElement;
    const pointers = new Map<number, [number, number]>();
    let pinchDist = 0;

    const getPinch = () => {
      const pts = [...pointers.values()];
      return pts.length < 2 ? 0 : Math.hypot(pts[0][0] - pts[1][0], pts[0][1] - pts[1][1]);
    };

    const zoomBy = (mult: number) => {
      const m = useGameStore.getState().cameraMode;
      const [minZ, maxZ] = CAMERA_ZOOM_RANGES[m] || [0.5, 2.2];
      zoomRef.current = THREE.MathUtils.clamp(zoomRef.current * mult, minZ, maxZ);
    };

    const onDown = (e: PointerEvent) => {
      pointers.set(e.pointerId, [e.clientX, e.clientY]);
      if (pointers.size === 2) pinchDist = getPinch();
    };

    const onMove = (e: PointerEvent) => {
      const pt = pointers.get(e.pointerId);
      if (!pt) return;
      const dx = e.clientX - pt[0];
      const dy = e.clientY - pt[1];
      pt[0] = e.clientX;
      pt[1] = e.clientY;

      if (pointers.size === 2) {
        const d = getPinch();
        if (pinchDist && d) zoomBy(pinchDist / d);
        pinchDist = d;
        return;
      }

      const mode = useGameStore.getState().cameraMode;
      if (mode === 1) {
        // 360-Degree Follow Camera orbit
        orbit360.current.yaw -= dx * 0.007;
        orbit360.current.pitch = THREE.MathUtils.clamp(orbit360.current.pitch + dy * 0.005, 0.08, 1.35);
      } else if (mode === 2) {
        // Interior Cockpit junction look-left/right
        cockpitLookYaw.current = THREE.MathUtils.clamp(cockpitLookYaw.current - dx * 0.005, -1.15, 1.15);
      } else if (mode === 5) {
        // Free Camera / Bird's-Eye
        const fc = freeCam.current;
        if (e.shiftKey || e.buttons === 2) {
          const c = Math.cos(fc.yaw);
          const s = Math.sin(fc.yaw);
          const k = fc.dist * zoomRef.current * 0.0025;
          fc.target.x += (-c * dx + s * dy) * k;
          fc.target.z += (s * dx + c * dy) * k;
        } else {
          fc.yaw -= dx * 0.006;
          fc.pitch = THREE.MathUtils.clamp(fc.pitch + dy * 0.005, 0.04, 1.48);
        }
      }
    };

    const onUp = (e: PointerEvent) => {
      pointers.delete(e.pointerId);
      pinchDist = 0;
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      zoomBy(e.deltaY > 0 ? 1.1 : 0.9);
    };

    const onContext = (e: MouseEvent) => e.preventDefault();

    dom.addEventListener('pointerdown', onDown);
    dom.addEventListener('pointermove', onMove);
    dom.addEventListener('pointerup', onUp);
    dom.addEventListener('pointercancel', onUp);
    dom.addEventListener('pointerleave', onUp);
    dom.addEventListener('wheel', onWheel, { passive: false });
    dom.addEventListener('contextmenu', onContext);

    return () => {
      dom.removeEventListener('pointerdown', onDown);
      dom.removeEventListener('pointermove', onMove);
      dom.removeEventListener('pointerup', onUp);
      dom.removeEventListener('pointercancel', onUp);
      dom.removeEventListener('pointerleave', onUp);
      dom.removeEventListener('wheel', onWheel);
      dom.removeEventListener('contextmenu', onContext);
    };
  }, [gl]);

  useFrame((_, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const persp = camera as THREE.PerspectiveCamera;
    const bus = getTargetBus();

    if (prevDriverMeshRef.current) {
      prevDriverMeshRef.current.visible = true;
      prevDriverMeshRef.current = null;
    }

    let mode = cameraMode;
    if (!bus && mode !== 5) {
      mode = 5;
    }

    const bx = bus?.x ?? 0;
    const by = bus?.y ?? 0;
    const bz = bus?.z ?? 0;
    const fx = bus ? -Math.sin(bus.rotY) : 0;
    const fz = bus ? -Math.cos(bus.rotY) : -1;
    const rx = -fz;
    const rz = fx;
    const busV = bus?.v ?? 0;

    const zm = zoomRef.current;
    let fov = 56;
    let posRate = 6.5;
    let lookRate = 8.5;

    switch (mode) {
      case 0: {
        // Mode 1: Default Camera (Critically damped chase with speed-reactive FOV)
        const dist = 17.5 * zm;
        const height = 6.8 * zm;
        desiredPos.current.set(bx - fx * dist, by + height, bz - fz * dist);
        desiredLook.current.set(bx + fx * 14, by + 2.2, bz + fz * 14);
        fov = 56 + Math.min(12, Math.abs(busV) * 0.55);
        break;
      }
      case 1: {
        // Mode 2: 360-Degree Follow Camera
        const r = 19 * zm;
        const c = Math.cos(orbit360.current.pitch);
        const yawWorld = (bus?.rotY ?? 0) + orbit360.current.yaw;
        desiredPos.current.set(
          bx + Math.sin(yawWorld) * c * r,
          by + 2.2 + Math.sin(orbit360.current.pitch) * r,
          bz + Math.cos(yawWorld) * c * r
        );
        desiredLook.current.set(bx, by + 1.8, bz);
        fov = 55;
        break;
      }
      case 2: {
        // Mode 3: Interior Cockpit Camera
        if (bus?.rig) {
          bus.rig.driverMesh.visible = false;
          prevDriverMeshRef.current = bus.rig.driverMesh;
          bus.rig.root.updateMatrixWorld(true);
          const eyeLocal = bus.rig.cockpitEyeLocal.clone();
          const lookDir = new THREE.Vector3(
            Math.sin(cockpitLookYaw.current) * -22,
            -1.4,
            Math.cos(cockpitLookYaw.current) * -22
          );
          const lookLocal = eyeLocal.clone().add(lookDir);
          bus.rig.chassis.localToWorld(eyeLocal);
          bus.rig.chassis.localToWorld(lookLocal);
          desiredPos.current.copy(eyeLocal);
          desiredLook.current.copy(lookLocal);
        } else {
          desiredPos.current.set(bx, by + 2.1, bz);
          desiredLook.current.set(bx + fx * 22, by + 1.4, bz + fz * 22);
        }
        fov = 72 * zm;
        posRate = 30;
        lookRate = 32;
        break;
      }
      case 3: {
        // Mode 4: Rear / Reverse Camera
        desiredPos.current.set(bx + fx * 15 * zm, by + 4.8 * zm, bz + fz * 15 * zm);
        desiredLook.current.set(bx - fx * 18, by + 1.6, bz - fz * 18);
        fov = 62;
        break;
      }
      case 4: {
        // Mode 5: Smart Context-Aware Camera
        let nearSquare = false;
        for (const n of WORLD_NODES) {
          if (n.kind === 'square' && Math.hypot(bx - n.x, bz - n.z) < (n.squareRadius || 28) + 28) {
            nearSquare = true;
            break;
          }
        }

        let context = 'Urban Cruise';
        if (bus?.isHalted || bus?.inBusBay) {
          // Clean curbside rear-quarter framing while docking/kneeling in recessed bus bay
          context = 'Bus Bay Docking';
          desiredPos.current.set(bx - fx * 12 * zm + rx * 7.5, by + 4.6, bz - fz * 12 * zm + rz * 7.5);
          desiredLook.current.set(bx + rx * 1.5, by + 1.6, bz + rz * 1.5);
          fov = 52;
        } else if (nearSquare || Math.abs(bus?.steer ?? 0) > 0.32) {
          // Elevated apex-looking sweep through turns & Grand Dynamic Squares
          context = nearSquare ? 'Grand Square Sweep' : 'Cornering Apex';
          const sideSign = (bus?.steer ?? 0) >= 0 ? -1 : 1;
          desiredPos.current.set(
            bx - fx * 19 * zm + rx * sideSign * 7,
            by + 11.5 * zm,
            bz - fz * 19 * zm + rz * sideSign * 7
          );
          desiredLook.current.set(bx + fx * 10, by + 1.8, bz + fz * 10);
          fov = 58;
        } else if (Math.abs(busV) > 16) {
          // Wider framing on highways/bypass
          context = 'Highway Express';
          desiredPos.current.set(bx - fx * 22 * zm, by + 7.8 * zm, bz - fz * 22 * zm);
          desiredLook.current.set(bx + fx * 20, by + 2.0, bz + fz * 20);
          fov = 66;
        } else {
          desiredPos.current.set(bx - fx * 16.5 * zm, by + 6.5 * zm, bz - fz * 16.5 * zm);
          desiredLook.current.set(bx + fx * 14, by + 2.0, bz + fz * 14);
          fov = 58;
        }

        if (context !== smartCtxRef.current) {
          smartCtxRef.current = context;
          useGameStore.getState().updateTelemetry({ smartCameraContext: context });
        }
        break;
      }
      case 5:
      default: {
        // Mode 6: Free Camera / Bird's-Eye View (with WASD pan when not driving)
        const fc = freeCam.current;
        if (!useGameStore.getState().isDrivingMode) {
          const panSpeed = Math.max(40, fc.dist * 0.7) * dt;
          const k = keysRef.current;
          const forwardX = -Math.sin(fc.yaw);
          const forwardZ = -Math.cos(fc.yaw);
          const rightX = Math.cos(fc.yaw);
          const rightZ = -Math.sin(fc.yaw);
          if (k.w || k.arrowup) {
            fc.target.x += forwardX * panSpeed;
            fc.target.z += forwardZ * panSpeed;
          }
          if (k.s || k.arrowdown) {
            fc.target.x -= forwardX * panSpeed;
            fc.target.z -= forwardZ * panSpeed;
          }
          if (k.d || k.arrowright) {
            fc.target.x += rightX * panSpeed;
            fc.target.z += rightZ * panSpeed;
          }
          if (k.a || k.arrowleft) {
            fc.target.x -= rightX * panSpeed;
            fc.target.z -= rightZ * panSpeed;
          }
        }
        const c = Math.cos(fc.pitch);
        const d = fc.dist * zm;
        desiredPos.current.set(
          fc.target.x + Math.sin(fc.yaw) * c * d,
          fc.target.y + Math.sin(fc.pitch) * d,
          fc.target.z + Math.cos(fc.yaw) * c * d
        );
        desiredLook.current.copy(fc.target);
        fov = 54;
        break;
      }
    }

    // Ground collision clamping (never dip under terrain hills outside cockpit)
    if (mode !== 2) {
      const groundAtCam = Terrain.getTerrainHeight(desiredPos.current.x, desiredPos.current.z);
      if (desiredPos.current.y < groundAtCam + 1.5) {
        desiredPos.current.y = groundAtCam + 1.5;
      }
    }

    const posAlpha = (1 - Math.exp(-posRate * dt)) * (mode === 2 ? 1 : transitionBoost.current.factor);
    const lookAlpha = (1 - Math.exp(-lookRate * dt)) * (mode === 2 ? 1 : transitionBoost.current.factor);

    camera.position.lerp(desiredPos.current, posAlpha);
    currentLook.current.lerp(desiredLook.current, lookAlpha);
    camera.lookAt(currentLook.current);

    if (persp.isPerspectiveCamera) {
      const targetNear = mode === 2 ? 0.35 : 0.5;
      if (Math.abs(persp.near - targetNear) > 0.001) persp.near = targetNear;
      persp.fov += (fov - persp.fov) * (1 - Math.exp(-5 * dt));
      persp.updateProjectionMatrix();
    }

    lookTargetOut.copy(currentLook.current);
  });

  return null;
};
