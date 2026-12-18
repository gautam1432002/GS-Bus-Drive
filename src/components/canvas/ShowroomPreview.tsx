import React, { useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import { BUS_ARCHETYPES, PAINT_SCHEMES } from '../../store/constants';
import { useConfigStore } from '../../store/useConfigStore';
import { useGameStore } from '../../store/useGameStore';
import { disposeObjectTree } from '../../engine/assets/disposeObject';
import { MaterialLibrary } from '../../engine/materials/MaterialLibrary';
import { buildProceduralBus } from '../../engine/vehicles/BusBuilder';
import { createVehicleDynamicState, updateVehicleMechanics } from '../../engine/vehicles/VehiclePhysics';

const ShowroomInner: React.FC = () => {
  const { gl, scene } = useThree();
  const busModel = useConfigStore((s) => s.busModel);
  const paintScheme = useConfigStore((s) => s.paintScheme);
  const customColors = useConfigStore((s) => s.customColors);
  const colorBody = useConfigStore((s) => s.colorBody);
  const colorRoof = useConfigStore((s) => s.colorRoof);
  const colorStripe = useConfigStore((s) => s.colorStripe);
  const rimFinish = useConfigStore((s) => s.rimFinish);
  const buildingTheme = useConfigStore((s) => s.buildingTheme);

  const spinWheels = useGameStore((s) => s.showroomSpinWheels);
  const doorsOpen = useGameStore((s) => s.showroomDoorsOpen);
  const lightsOn = useGameStore((s) => s.showroomLightsOn);

  const dynRef = useRef(createVehicleDynamicState());

  useEffect(() => {
    const pmrem = new THREE.PMREMGenerator(gl);
    const cv = document.createElement('canvas');
    cv.width = 256;
    cv.height = 128;
    const ctx = cv.getContext('2d')!;
    const grad = ctx.createLinearGradient(0, 0, 0, 128);
    grad.addColorStop(0, '#4d82bd');
    grad.addColorStop(0.49, '#e0eef9');
    grad.addColorStop(0.5, '#3b4248');
    grad.addColorStop(1, '#1e242b');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 128);
    const tex = new THREE.CanvasTexture(cv);
    tex.mapping = THREE.EquirectangularReflectionMapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    const env = pmrem.fromEquirectangular(tex).texture;
    scene.environment = env;
    tex.dispose();
    pmrem.dispose();
    return () => env.dispose();
  }, [gl, scene]);

  const livery = useMemo<[string, string, string]>(() => {
    if (customColors) return [colorBody, colorRoof, colorStripe];
    const sch = PAINT_SCHEMES[paintScheme] || PAINT_SCHEMES[0];
    return [sch.body, sch.roof, sch.stripe];
  }, [customColors, paintScheme, colorBody, colorRoof, colorStripe]);

  const arch = BUS_ARCHETYPES[busModel] || BUS_ARCHETYPES[0];

  const busRig = useMemo(() => {
    const rig = buildProceduralBus({
      archetype: arch,
      livery,
      rimFinish,
      displayText: arch.category === 'city' ? 'C1 > METRO CENTRAL' : 'IC-10 > GREENVALE',
      withHeadlightSpot: true,
    });
    rig.root.position.set(0, 0.04, 0);
    rig.root.rotation.y = -Math.PI / 2;
    return rig;
  }, [arch, livery, rimFinish]);

  useEffect(() => {
    return () => disposeObjectTree(busRig.root);
  }, [busRig]);

  const stageGroup = useMemo(() => {
    const g = new THREE.Group();
    const asphalt = MaterialLibrary.getRoadMaterial('urban', 4, 2);
    const concrete = MaterialLibrary.getConcreteMaterial(4, 2, 0xcac6bc);
    const facade = MaterialLibrary.getFacadeMaterial('curtainGlass', buildingTheme, 3, 2, 0.25);

    const floor = new THREE.Mesh(new THREE.CylinderGeometry(28, 28, 0.3, 48), asphalt);
    floor.position.y = -0.15;
    floor.receiveShadow = true;
    g.add(floor);

    const turntableRing = new THREE.Mesh(
      new THREE.RingGeometry(8.5, 9.0, 48),
      new THREE.MeshBasicMaterial({ color: 0xfbbf24, side: THREE.DoubleSide })
    );
    turntableRing.rotation.x = -Math.PI / 2;
    turntableRing.position.y = 0.02;
    g.add(turntableRing);

    const curb = new THREE.Mesh(new THREE.BoxGeometry(36, 0.22, 7), concrete);
    curb.position.set(0, 0.11, -8.5);
    curb.receiveShadow = true;
    g.add(curb);

    const backdrop = new THREE.Mesh(new THREE.BoxGeometry(14, 16, 8), facade);
    backdrop.position.set(-6, 8, -17);
    backdrop.castShadow = true;
    g.add(backdrop);

    return g;
  }, [buildingTheme]);

  useEffect(() => {
    return () => disposeObjectTree(stageGroup);
  }, [stageGroup]);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    updateVehicleMechanics(busRig, dynRef.current, {
      velocity: spinWheels ? 9.5 : 0,
      steerInput: spinWheels ? Math.sin(state.clock.elapsedTime * 0.9) * 0.35 : 0,
      gear: 'D',
      braking: !spinWheels,
      doorsOpen,
      kneeling: doorsOpen,
      lightsOn,
      wipersOn: false,
      leftIndicator: spinWheels && Math.sin(state.clock.elapsedTime * 0.9) > 0.2,
      rightIndicator: spinWheels && Math.sin(state.clock.elapsedTime * 0.9) < -0.2,
      hazards: doorsOpen,
      wheelbase: arch.wheelbase,
      dt,
      simTime: state.clock.elapsedTime,
    });
  });

  return (
    <>
      <color attach="background" args={[0x0f172a]} />
      <hemisphereLight args={[0xdff0ff, 0x2c323a, 0.62]} />
      <directionalLight
        position={[-16, 26, 16]}
        intensity={2.85}
        color={0xfff3d8}
        castShadow
        shadow-mapSize-width={2048}
        shadow-mapSize-height={2048}
        shadow-camera-left={-22}
        shadow-camera-right={22}
        shadow-camera-top={22}
        shadow-camera-bottom={-22}
        shadow-bias={-0.0003}
        shadow-normalBias={0.04}
      />
      <directionalLight position={[18, 12, -14]} intensity={0.85} color={0x93c5fd} />
      <primitive object={stageGroup} />
      <primitive object={busRig.root} />
      <OrbitControls
        enablePan={false}
        minDistance={8}
        maxDistance={32}
        minPolarAngle={0.18}
        maxPolarAngle={Math.PI / 2 - 0.04}
        target={[0, 1.5, 0]}
      />
    </>
  );
};

export const ShowroomPreview: React.FC = () => {
  return (
    <Canvas
      shadows
      dpr={[1, 2]}
      camera={{ position: [14, 5.5, 16], fov: 42, near: 0.3, far: 180 }}
      gl={{ antialias: true, toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 1.02 }}
      className="w-full h-full block"
    >
      <ShowroomInner />
    </Canvas>
  );
};
