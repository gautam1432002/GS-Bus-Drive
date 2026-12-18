import React, { useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import gsap from 'gsap';
import { useConfigStore } from '../../store/useConfigStore';
import { useGameStore } from '../../store/useGameStore';
import { useMapStore } from '../../store/useMapStore';
import { disposeObjectTree } from '../../engine/assets/disposeObject';
import { MaterialLibrary } from '../../engine/materials/MaterialLibrary';
import { createSkyMaterial } from '../../engine/shaders/SkyShader';
import { Terrain } from '../../engine/world/TerrainBuilder';
import { registerWorldTerrainGrading } from '../../engine/world/WorldGraph';
import { buildRoadNetworkMeshes } from '../../engine/world/RoadMeshBuilder';
import { buildIntersections } from '../../engine/world/IntersectionBuilder';
import { buildBusBayMeshes } from '../../engine/world/BusBayBuilder';
import { buildGrandSquares } from '../../engine/world/GrandSquares';
import { SignalVisualController } from '../../engine/world/SignalController';
import { buildTerminals } from '../../engine/world/TerminalBuilder';
import { buildDistrictArchitecture } from '../../engine/world/DistrictBuildings';
import { buildFoliageAndProps } from '../../engine/world/FoliageAndProps';
import { buildRegionalLandmarks } from '../../engine/world/Landmarks';
import { AtmosphericParticles } from '../../engine/world/ParticleSystem';
import { SimulationEngine } from '../../engine/sim/SimulationEngine';
import { TimeOfDay } from '../../types/game';
import { CameraRig, TargetBusInfo } from './CameraRig';
import { PostProcessingEffects } from './PostProcessingEffects';

interface EnvPreset {
  topSky: number;
  horizonSky: number;
  sunColor: number;
  fogColor: number;
  hemiSky: number;
  hemiGround: number;
  hemiInt: number;
  sunInt: number;
  sunDir: [number, number, number];
  starInt: number;
  cloudInt: number;
  windowEmissive: number;
  lampEmissive: number;
  waterDeep: number;
  waterShallow: number;
}

const ENV_PRESETS: Record<TimeOfDay, EnvPreset> = {
  0: {
    topSky: 0x2e75b8,
    horizonSky: 0xc8e3f7,
    sunColor: 0xfff5dc,
    fogColor: 0xc2def2,
    hemiSky: 0xdff0ff,
    hemiGround: 0x56644a,
    hemiInt: 1.05,
    sunInt: 1.6,
    sunDir: [-70, 110, 48],
    starInt: 0,
    cloudInt: 1.0,
    windowEmissive: 0,
    lampEmissive: 0,
    waterDeep: 0x134e78,
    waterShallow: 0x2e88b5,
  },
  1: {
    topSky: 0x392f5a,
    horizonSky: 0xf49456,
    sunColor: 0xff9248,
    fogColor: 0xe6976a,
    hemiSky: 0xffd0a0,
    hemiGround: 0x4b4238,
    hemiInt: 0.85,
    sunInt: 1.3,
    sunDir: [-120, 32, 48],
    starInt: 0.25,
    cloudInt: 0.9,
    windowEmissive: 0.65,
    lampEmissive: 1.2,
    waterDeep: 0x1c3a5e,
    waterShallow: 0x4a6f8c,
  },
  2: {
    topSky: 0x040814,
    horizonSky: 0x132042,
    sunColor: 0x9bb8ff,
    fogColor: 0x0a1328,
    hemiSky: 0x7083b8,
    hemiGround: 0x161a24,
    hemiInt: 0.44,
    sunInt: 0.48,
    sunDir: [80, 95, -55],
    starInt: 1.0,
    cloudInt: 0.25,
    windowEmissive: 1.35,
    lampEmissive: 2.6,
    waterDeep: 0x081529,
    waterShallow: 0x123254,
  },
};

function createProceduralEnvMaps(gl: THREE.WebGLRenderer): THREE.Texture[] {
  const pmrem = new THREE.PMREMGenerator(gl);
  const stops: [number, number, number][] = [
    [0x65a0d8, 0xe4f0f8, 0x5c6854],
    [0xe48454, 0xffd6ac, 0x534a3e],
    [0x081022, 0x263560, 0x12161e],
  ];
  const hexStr = (n: number) => '#' + n.toString(16).padStart(6, '0');

  const textures = stops.map(([top, mid, bot]) => {
    const cv = document.createElement('canvas');
    cv.width = 256;
    cv.height = 128;
    const ctx = cv.getContext('2d')!;
    const grad = ctx.createLinearGradient(0, 0, 0, 128);
    grad.addColorStop(0, hexStr(top));
    grad.addColorStop(0.49, hexStr(mid));
    grad.addColorStop(0.5, hexStr(bot));
    grad.addColorStop(1, hexStr(bot));
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 128);

    const tex = new THREE.CanvasTexture(cv);
    tex.mapping = THREE.EquirectangularReflectionMapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    const rt = pmrem.fromEquirectangular(tex).texture;
    tex.dispose();
    return rt;
  });

  pmrem.dispose();
  return textures;
}

interface InnerProps {
  keysRef: React.MutableRefObject<Record<string, boolean>>;
}

const CityWorldInner: React.FC<InnerProps> = ({ keysRef }) => {
  const { scene, gl, camera } = useThree();

  const timeOfDay = useGameStore((s) => s.timeOfDay);
  const paused = useGameStore((s) => s.paused);
  const simSpeed = useGameStore((s) => s.simSpeed);
  const routes = useGameStore((s) => s.routes);
  const selectedRouteId = useGameStore((s) => s.selectedRouteId);
  const isDrivingMode = useGameStore((s) => s.isDrivingMode);
  const simSessionId = useGameStore((s) => s.simSessionId);
  const routeFilter = useGameStore((s) => s.routeFilter);
  const categoryFilter = useGameStore((s) => s.categoryFilter);
  const followBusRequest = useGameStore((s) => s.followBusRequest);
  const cameraMode = useGameStore((s) => s.cameraMode);
  const wipersOn = useGameStore((s) => s.wipersOn);

  const mapVersion = useMapStore((s) => s.mapVersion);
  const trafficDensity = useMapStore((s) => s.trafficDensity);
  const pedestrianDensity = useMapStore((s) => s.pedestrianDensity);
  const signalCycleSpeed = useMapStore((s) => s.signalCycleSpeed);

  const busModel = useConfigStore((s) => s.busModel);
  const customColors = useConfigStore((s) => s.customColors);
  const paintScheme = useConfigStore((s) => s.paintScheme);
  const colorBody = useConfigStore((s) => s.colorBody);
  const colorRoof = useConfigStore((s) => s.colorRoof);
  const colorStripe = useConfigStore((s) => s.colorStripe);
  const rimFinish = useConfigStore((s) => s.rimFinish);
  const fleetPaintRule = useConfigStore((s) => s.fleetPaintRule);
  const buildingTheme = useConfigStore((s) => s.buildingTheme);
  const graphicsQuality = useConfigStore((s) => s.graphicsQuality);

  const lookTargetRef = useRef(new THREE.Vector3(0, 0, 0));
  const sunOffsetRef = useRef(new THREE.Vector3(-70, 110, 48));
  const hemiRef = useRef<THREE.HemisphereLight>(null);
  const sunRef = useRef<THREE.DirectionalLight>(null);
  const skyMeshRef = useRef<THREE.Mesh>(null);
  const worldRootRef = useRef<THREE.Group>(null);

  const skySetup = useMemo(() => createSkyMaterial(), []);
  const envMaps = useMemo(() => createProceduralEnvMaps(gl), [gl]);

  // Build 3.6km Regional World
  const worldParts = useMemo(() => {
    registerWorldTerrainGrading();
    MaterialLibrary.clearFacadeCache();

    const terrainMesh = Terrain.buildTerrainMesh();
    const roadsGroup = buildRoadNetworkMeshes();
    const intersectionsGroup = buildIntersections();
    const bays = buildBusBayMeshes();
    const squares = buildGrandSquares();
    const terminalsGroup = buildTerminals();
    const districts = buildDistrictArchitecture(buildingTheme, timeOfDay);
    const foliage = buildFoliageAndProps(timeOfDay);
    const landmarks = buildRegionalLandmarks();
    const signals = new SignalVisualController();
    signals.build();
    const particles = new AtmosphericParticles(graphicsQuality, timeOfDay);

    return {
      terrainMesh,
      roadsGroup,
      intersectionsGroup,
      bays,
      squares,
      terminalsGroup,
      districts,
      foliage,
      landmarks,
      signals,
      particles,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapVersion, buildingTheme, graphicsQuality]);

  useEffect(() => {
    const root = worldRootRef.current;
    if (!root) return;
    const p = worldParts;
    root.add(
      p.terrainMesh,
      p.roadsGroup,
      p.intersectionsGroup,
      p.bays.group,
      p.squares.group,
      p.terminalsGroup,
      p.districts.group,
      p.foliage.group,
      p.landmarks.group,
      p.signals.group,
      p.particles.points
    );

    return () => {
      root.remove(
        p.terrainMesh,
        p.roadsGroup,
        p.intersectionsGroup,
        p.bays.group,
        p.squares.group,
        p.terminalsGroup,
        p.districts.group,
        p.foliage.group,
        p.landmarks.group,
        p.signals.group,
        p.particles.points
      );
      p.signals.dispose();
      p.particles.dispose();
      disposeObjectTree(p.terrainMesh);
      disposeObjectTree(p.roadsGroup);
      disposeObjectTree(p.intersectionsGroup);
      disposeObjectTree(p.bays.group);
      disposeObjectTree(p.squares.group);
      disposeObjectTree(p.terminalsGroup);
      disposeObjectTree(p.districts.group);
      disposeObjectTree(p.foliage.group);
      disposeObjectTree(p.landmarks.group);
    };
  }, [worldParts]);

  // Smooth GSAP Time-of-Day transitions
  useEffect(() => {
    const preset = ENV_PRESETS[timeOfDay];
    if (envMaps[timeOfDay]) scene.environment = envMaps[timeOfDay];

    const fog = scene.fog as THREE.Fog;
    const targetFog = new THREE.Color(preset.fogColor);
    const targetTop = new THREE.Color(preset.topSky);
    const targetHor = new THREE.Color(preset.horizonSky);
    const targetSun = new THREE.Color(preset.sunColor);
    const targetHemiSky = new THREE.Color(preset.hemiSky);
    const targetHemiGnd = new THREE.Color(preset.hemiGround);
    const targetWDeep = new THREE.Color(preset.waterDeep);
    const targetWShal = new THREE.Color(preset.waterShallow);

    const animProxy = {
      winEm: preset.windowEmissive,
      lampEm: worldParts.foliage.streetLampMaterial.emissiveIntensity,
      star: skySetup.uniforms.uStarIntensity.value,
      cloud: skySetup.uniforms.uCloudIntensity.value,
      sx: sunOffsetRef.current.x,
      sy: sunOffsetRef.current.y,
      sz: sunOffsetRef.current.z,
    };

    gsap.to(animProxy, {
      lampEm: preset.lampEmissive,
      star: preset.starInt,
      cloud: preset.cloudInt,
      sx: preset.sunDir[0],
      sy: preset.sunDir[1],
      sz: preset.sunDir[2],
      duration: 1.1,
      ease: 'power2.inOut',
      onUpdate: () => {
        MaterialLibrary.updateAllFacadeThemeOrEmissive(preset.windowEmissive);
        worldParts.foliage.streetLampMaterial.emissiveIntensity = animProxy.lampEm;
        skySetup.uniforms.uStarIntensity.value = animProxy.star;
        skySetup.uniforms.uCloudIntensity.value = animProxy.cloud;
        sunOffsetRef.current.set(animProxy.sx, animProxy.sy, animProxy.sz);
        skySetup.uniforms.uSunDir.value.copy(sunOffsetRef.current).normalize();
      },
    });

    if (fog) gsap.to(fog.color, { r: targetFog.r, g: targetFog.g, b: targetFog.b, duration: 1.1 });
    gsap.to(skySetup.uniforms.uTopColor.value, { r: targetTop.r, g: targetTop.g, b: targetTop.b, duration: 1.1 });
    gsap.to(skySetup.uniforms.uHorizonColor.value, { r: targetHor.r, g: targetHor.g, b: targetHor.b, duration: 1.1 });
    gsap.to(skySetup.uniforms.uSunColor.value, { r: targetSun.r, g: targetSun.g, b: targetSun.b, duration: 1.1 });

    const waterSets = [
      worldParts.districts.riverWaterUniforms,
      worldParts.districts.lakeWaterUniforms,
      ...worldParts.squares.waterUniforms,
    ];
    for (const wu of waterSets) {
      wu.uDeepColor.value.copy(targetWDeep);
      wu.uShallowColor.value.copy(targetWShal);
      wu.uSkyColor.value.copy(targetHor);
      wu.uSunColor.value.copy(targetSun);
      wu.uSunDir.value.set(...preset.sunDir).normalize();
    }

    if (hemiRef.current) {
      gsap.to(hemiRef.current, { intensity: preset.hemiInt, duration: 1.1 });
      gsap.to(hemiRef.current.color, { r: targetHemiSky.r, g: targetHemiSky.g, b: targetHemiSky.b, duration: 1.1 });
      gsap.to(hemiRef.current.groundColor, { r: targetHemiGnd.r, g: targetHemiGnd.g, b: targetHemiGnd.b, duration: 1.1 });
    }
    if (sunRef.current) {
      gsap.to(sunRef.current, { intensity: preset.sunInt, duration: 1.1 });
      gsap.to(sunRef.current.color, { r: targetSun.r, g: targetSun.g, b: targetSun.b, duration: 1.1 });
    }

    worldParts.particles.setTimeOfDay(timeOfDay);
  }, [timeOfDay, envMaps, scene, skySetup, worldParts]);

  // Shadow quality (High = 4096x4096, Balanced = 2048x2048, Performance = off)
  useEffect(() => {
    if (!sunRef.current) return;
    const sun = sunRef.current;
    sun.castShadow = graphicsQuality > 0;
    const mapRes = graphicsQuality === 2 ? 4096 : 2048;
    if (sun.shadow.mapSize.x !== mapRes) {
      sun.shadow.mapSize.set(mapRes, mapRes);
      if (sun.shadow.map) {
        sun.shadow.map.dispose();
        sun.shadow.map = null;
      }
    }
  }, [graphicsQuality]);

  const simEngine = useMemo(() => {
    const store = useGameStore.getState();
    return new SimulationEngine({
      onTelemetry: (t) => store.updateTelemetry(t),
      onMinimap: (b) => store.setMinimapBuses(b),
      onToast: (txt, col) => store.pushToast(txt, col),
      onTripEnd: (summary) => store.setTripSummary(summary),
      onOrbitTargets: (targets) => store.setOrbitTargets(targets),
    });
  }, []);

  useEffect(() => {
    const root = worldRootRef.current;
    if (!root) return;
    const livery = useConfigStore.getState().getActiveLivery();
    simEngine.initSession({
      routes,
      selectedRouteId,
      isDrivingMode,
      busModel,
      livery,
      rimFinish,
      fleetPaintRule,
      trafficDensity,
      signalCycleSpeed,
      timeOfDay,
    });
    root.add(simEngine.rootGroup);
    return () => {
      root.remove(simEngine.rootGroup);
      simEngine.dispose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [simSessionId]);

  useEffect(() => {
    simEngine.setTrafficDensity(trafficDensity);
  }, [trafficDensity, simEngine]);

  useEffect(() => {
    simEngine.setRouteFilter(routeFilter, categoryFilter);
  }, [routeFilter, categoryFilter, simEngine]);

  useEffect(() => {
    if (followBusRequest === 0) return;
    simEngine.cycleFollowedBus(followBusRequest > 0 ? 1 : -1);
  }, [followBusRequest, simEngine]);

  // Driving keyboard shortcuts for Lights (L), Doors (K), Gear (G / Shift+G), Handbrake (B), Indicators (Q/E/H)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      const p = simEngine.player;
      if (!p) return;

      if (k === 'l') {
        p.manualLights = !p.manualLights;
      } else if (k === 'k' && Math.abs(p.v) < 0.6) {
        p.manualDoors = !p.manualDoors;
      } else if (k === 'q') {
        p.leftInd = !p.leftInd;
        p.rightInd = false;
        p.hazards = false;
      } else if (k === 'e' && e.shiftKey) {
        // Shift+E for right turn indicator (plain E cycles time of day)
        p.rightInd = !p.rightInd;
        p.leftInd = false;
        p.hazards = false;
      } else if (k === 'h') {
        p.hazards = !p.hazards;
      } else if (k === 'r') {
        p.gear = p.gear === 'R' ? 'D' : 'R';
        if (p.gear === 'R' && useConfigStore.getState().autoReverseCam) {
          useGameStore.getState().setCameraMode(3); // Auto-switch to Rear/Reverse Cam
        } else if (p.gear === 'D' && useGameStore.getState().cameraMode === 3) {
          useGameStore.getState().setCameraMode(useConfigStore.getState().defaultCamera);
        }
      } else if (k === 'g') {
        p.gear = p.gear === 'D' ? 'N' : p.gear === 'N' ? 'R' : 'D';
      } else if (k === 'f') {
        p.handbrake = !p.handbrake;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [simEngine]);

  useFrame((state, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const elapsed = state.clock.elapsedTime;

    const fleetEvents = useGameStore.getState().consumeFleetAdjusts();
    if (fleetEvents.length > 0) {
      fleetEvents.forEach((ev) => simEngine.applyFleetAdjust(ev.routeId, ev.origin, ev.delta));
    }

    const livery: [string, string, string] = customColors
      ? [colorBody, colorRoof, colorStripe]
      : useConfigStore.getState().getActiveLivery();

    simEngine.step(dt, {
      paused,
      simSpeed,
      keys: keysRef.current,
      timeOfDay,
      busModel,
      livery,
      rimFinish,
      fleetPaintRule,
      wipersOn,
      inCockpit: cameraMode === 2,
    });

    skySetup.uniforms.uTime.value = elapsed;
    worldParts.districts.riverWaterUniforms.uTime.value = elapsed;
    worldParts.districts.lakeWaterUniforms.uTime.value = elapsed;
    worldParts.squares.waterUniforms.forEach((u) => (u.uTime.value = elapsed));
    worldParts.foliage.foliageTimeUniform.value = elapsed;
    worldParts.squares.kineticObjects.forEach((obj, i) => {
      obj.rotation.y = elapsed * (0.65 + i * 0.15);
    });

    if (!paused) {
      worldParts.landmarks.update(dt * Math.min(simSpeed, 3), simEngine.simTime, pedestrianDensity);
      worldParts.signals.update(simEngine.simTime, signalCycleSpeed);
      worldParts.particles.update(dt, elapsed);
    }

    if (skyMeshRef.current) {
      skyMeshRef.current.position.copy(camera.position);
    }
    if (sunRef.current) {
      sunRef.current.position.copy(lookTargetRef.current).add(sunOffsetRef.current);
      sunRef.current.target.position.copy(lookTargetRef.current);
      sunRef.current.target.updateMatrixWorld();
    }
  });

  const getTargetBus = (): TargetBusInfo | null => {
    const active = simEngine.player || simEngine.followedBus;
    if (!active) return null;
    const isPlayer = active === simEngine.player;
    const tel = useGameStore.getState().telemetry;
    return {
      x: active.rig.root.position.x,
      y: active.rig.root.position.y,
      z: active.rig.root.position.z,
      rotY: active.rig.root.rotation.y,
      v: active.v,
      steer: isPlayer ? simEngine.player!.steer : simEngine.followedBus!.steerInput,
      inBusBay: tel.inBusBay,
      isHalted: tel.isHalted,
      rig: active.rig,
    };
  };

  return (
    <>
      <fog attach="fog" args={[0xc2def2, 260, 1450]} />
      <hemisphereLight ref={hemiRef} args={[0xdff0ff, 0x56644a, 1.05]} />
      <directionalLight
        ref={sunRef}
        castShadow
        intensity={1.6}
        color={0xfff5dc}
        shadow-mapSize-width={2048}
        shadow-mapSize-height={2048}
        shadow-bias={-0.00035}
        shadow-normalBias={0.32}
        shadow-camera-left={-145}
        shadow-camera-right={145}
        shadow-camera-top={145}
        shadow-camera-bottom={-145}
        shadow-camera-far={520}
      />

      <mesh ref={skyMeshRef} material={skySetup.material} renderOrder={-1}>
        <sphereGeometry args={[2100, 28, 18]} />
      </mesh>

      <group ref={worldRootRef} />

      <CameraRig getTargetBus={getTargetBus} keysRef={keysRef} lookTargetOut={lookTargetRef.current} />
      <PostProcessingEffects quality={graphicsQuality} />
    </>
  );
};

export const CityScene: React.FC<InnerProps> = ({ keysRef }) => {
  const graphicsQuality = useConfigStore((s) => s.graphicsQuality);
  const dpr: [number, number] =
    graphicsQuality === 2 ? [1, 2] : graphicsQuality === 1 ? [1, 1.4] : [1, 1];

  return (
    <Canvas
      shadows={graphicsQuality > 0}
      dpr={dpr}
      camera={{ position: [0, 60, 140], fov: 56, near: 0.12, far: 3800 }}
      gl={{
        antialias: true,
        toneMapping: THREE.ACESFilmicToneMapping,
        toneMappingExposure: 1.05,
      }}
      className="w-full h-full block touch-none"
    >
      <CityWorldInner keysRef={keysRef} />
    </Canvas>
  );
};
