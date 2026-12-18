import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Home,
  Pause,
  Play,
  Sun,
  Sunset,
  Moon,
  Volume2,
  VolumeX,
  ListFilter,
  Megaphone,
  RotateCcw,
  Maximize2,
  Minimize2,
  Sparkles,
  Compass,
} from 'lucide-react';
import { CAMERA_MODES, ROAD_CLASS_SPECS } from '../../store/constants';
import { useConfigStore } from '../../store/useConfigStore';
import { useGameStore } from '../../store/useGameStore';
import { BUS_BAYS } from '../../engine/world/BusBayBuilder';
import { PARK_LAKE_CENTER, getRiverCenterX } from '../../engine/world/TerrainBuilder';
import { NODE_MAP, WORLD_EDGES, WORLD_NODES, findEdgeBetween, getEdgeSpline } from '../../engine/world/WorldGraph';
import { SoundEngine } from '../../engine/audio/SoundEngine';

interface GameHudProps {
  keysRef: React.MutableRefObject<Record<string, boolean>>;
}

export const GameHud: React.FC<GameHudProps> = ({ keysRef }) => {
  const routes = useGameStore((s) => s.routes);
  const timeOfDay = useGameStore((s) => s.timeOfDay);
  const isDrivingMode = useGameStore((s) => s.isDrivingMode);
  const paused = useGameStore((s) => s.paused);
  const simSpeed = useGameStore((s) => s.simSpeed);
  const cameraMode = useGameStore((s) => s.cameraMode);
  const wipersOn = useGameStore((s) => s.wipersOn);
  const showRouteStrips = useGameStore((s) => s.showRouteStrips);
  const orbitTargets = useGameStore((s) => s.orbitTargets);
  const routeFilter = useGameStore((s) => s.routeFilter);
  const categoryFilter = useGameStore((s) => s.categoryFilter);
  const telemetry = useGameStore((s) => s.telemetry);
  const minimapBuses = useGameStore((s) => s.minimapBuses);
  const toasts = useGameStore((s) => s.toasts);
  const tripSummary = useGameStore((s) => s.tripSummary);

  const cycleTimeOfDay = useGameStore((s) => s.cycleTimeOfDay);
  const togglePause = useGameStore((s) => s.togglePause);
  const setSimSpeed = useGameStore((s) => s.setSimSpeed);
  const setCameraMode = useGameStore((s) => s.setCameraMode);
  const toggleWipers = useGameStore((s) => s.toggleWipers);
  const toggleRouteStrips = useGameStore((s) => s.toggleRouteStrips);
  const jumpFreeCameraTo = useGameStore((s) => s.jumpFreeCameraTo);
  const setRouteFilter = useGameStore((s) => s.setRouteFilter);
  const setCategoryFilter = useGameStore((s) => s.setCategoryFilter);
  const cycleFollowedBus = useGameStore((s) => s.cycleFollowedBus);
  const adjustRouteFleet = useGameStore((s) => s.adjustRouteFleet);
  const exitToHome = useGameStore((s) => s.exitToHome);
  const startSimulation = useGameStore((s) => s.startSimulation);
  const pushToast = useGameStore((s) => s.pushToast);

  const audioEnabled = useConfigStore((s) => s.audioEnabled);
  const masterVolume = useConfigStore((s) => s.masterVolume);
  const defaultCamera = useConfigStore((s) => s.defaultCamera);
  const updateConfig = useConfigStore((s) => s.updateConfig);

  const [mobileRoutesOpen, setMobileRoutesOpen] = useState(false);
  const [minimapExpanded, setMinimapExpanded] = useState(false);
  const mmRef = useRef<HTMLCanvasElement>(null);

  // Draw Regional Minimap (3.6km world)
  useEffect(() => {
    const cv = mmRef.current;
    if (!cv) return;
    const ctx = cv.getContext('2d');
    if (!ctx) return;

    const w = cv.width;
    const h = cv.height;
    const k = minimapExpanded ? 0.085 : 0.058;
    const px = (x: number) => w / 2 + x * k;
    const pz = (z: number) => h / 2 + z * k;

    ctx.clearRect(0, 0, w, h);

    // River
    ctx.strokeStyle = '#3b82f6';
    ctx.lineWidth = Math.max(2, 46 * k);
    ctx.beginPath();
    for (let z = -1600; z <= 1600; z += 120) {
      const rx = getRiverCenterX(z);
      if (z === -1600) ctx.moveTo(px(rx), pz(z));
      else ctx.lineTo(px(rx), pz(z));
    }
    ctx.stroke();

    // Lake
    ctx.fillStyle = '#3b82f6';
    ctx.beginPath();
    ctx.ellipse(px(PARK_LAKE_CENTER.x), pz(PARK_LAKE_CENTER.z), PARK_LAKE_CENTER.rx * k, PARK_LAKE_CENTER.rz * k, 0, 0, Math.PI * 2);
    ctx.fill();

    // Road Edges
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.5)';
    for (const edge of WORLD_EDGES) {
      const spec = ROAD_CLASS_SPECS[edge.roadClass];
      const { samples } = getEdgeSpline(edge.id);
      ctx.lineWidth = Math.max(0.8, spec.lanes * 0.6);
      ctx.beginPath();
      samples.forEach((sp, i) => (i === 0 ? ctx.moveTo(px(sp.x), pz(sp.z)) : ctx.lineTo(px(sp.x), pz(sp.z))));
      ctx.stroke();
    }

    // Grand Squares
    for (const n of WORLD_NODES) {
      if (n.kind === 'square') {
        ctx.strokeStyle = '#fbbf24';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(px(n.x), pz(n.z), 3.2, 0, Math.PI * 2);
        ctx.stroke();
      } else if (n.kind === 'village') {
        ctx.fillStyle = '#84cc16';
        ctx.beginPath();
        ctx.arc(px(n.x), pz(n.z), 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Active Routes along actual curved road splines
    routes.forEach((r) => {
      if (routeFilter && routeFilter !== r.id) return;
      if (categoryFilter !== 'all' && r.category !== categoryFilter) return;
      ctx.strokeStyle = r.color;
      ctx.lineWidth = 2.2;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      let started = false;
      for (let i = 0; i < r.nodePath.length - 1; i++) {
        const pair = findEdgeBetween(r.nodePath[i], r.nodePath[i + 1]);
        if (pair) {
          const sp = getEdgeSpline(pair.edge.id).samples;
          const ordered = pair.forward ? sp : [...sp].reverse();
          for (const pt of ordered) {
            if (!started) {
              ctx.moveTo(px(pt.x), pz(pt.z));
              started = true;
            } else {
              ctx.lineTo(px(pt.x), pz(pt.z));
            }
          }
        } else {
          const n = NODE_MAP.get(r.nodePath[i + 1]);
          if (n) ctx.lineTo(px(n.x), pz(n.z));
        }
      }
      ctx.stroke();
    });

    // Recessed bays
    if (minimapExpanded) {
      ctx.fillStyle = '#38bdf8';
      for (const bay of BUS_BAYS) {
        ctx.beginPath();
        ctx.arc(px(bay.dockPose.x), pz(bay.dockPose.z), 1.6, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Buses
    minimapBuses.forEach((b) => {
      if (!b.visible) return;
      if (b.isPlayer) {
        ctx.save();
        ctx.translate(px(b.x), pz(b.z));
        ctx.rotate(-b.rotY);
        ctx.fillStyle = '#ffc20e';
        ctx.beginPath();
        ctx.moveTo(0, -6.5);
        ctx.lineTo(4.5, 4.5);
        ctx.lineTo(-4.5, 4.5);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      } else {
        ctx.fillStyle = b.isFollowed ? '#ffc20e' : '#ffffff';
        ctx.beginPath();
        ctx.arc(px(b.x), pz(b.z), b.isFollowed ? 3.4 : 2.1, 0, Math.PI * 2);
        ctx.fill();
      }
    });
  }, [minimapBuses, routes, routeFilter, categoryFilter, minimapExpanded]);

  const setKey = (k: string, down: boolean) => {
    keysRef.current[k] = down;
  };

  const signalDotColor =
    telemetry.signalState === 'go'
      ? 'bg-emerald-400 shadow-emerald-400/60'
      : telemetry.signalState === 'slow'
      ? 'bg-amber-400 shadow-amber-400/60'
      : 'bg-rose-500 shadow-rose-500/60';

  const speedPct = Math.min(100, (telemetry.speedKmh / 95) * 100);
  const envLabels = ['Day', 'Golden Hr', 'Night'];
  const envIcons = [
    <Sun key="d" className="w-3.5 h-3.5 text-amber-300" />,
    <Sunset key="e" className="w-3.5 h-3.5 text-orange-300" />,
    <Moon key="n" className="w-3.5 h-3.5 text-sky-300" />,
  ];

  return (
    <div className="fixed inset-0 pointer-events-none z-20 select-none">
      {/* Reverse Guide Lines Overlay in Mode 4 (Rear / Reverse Camera) */}
      {cameraMode === 3 && (
        <svg
          viewBox="0 0 400 220"
          className="fixed bottom-12 left-1/2 -translate-x-1/2 w-80 h-44 pointer-events-none opacity-65"
        >
          <path d="M 90 215 L 145 95" stroke="#22c55e" strokeWidth="3" strokeDasharray="8 6" />
          <path d="M 310 215 L 255 95" stroke="#22c55e" strokeWidth="3" strokeDasharray="8 6" />
          <path d="M 145 95 L 255 95" stroke="#ef4444" strokeWidth="2.5" />
          <path d="M 122 145 L 278 145" stroke="#f59e0b" strokeWidth="2" strokeDasharray="6 4" />
        </svg>
      )}

      {/* Top Bar */}
      <div className="p-3 flex flex-wrap items-start justify-between gap-2">
        <div className="pointer-events-auto bg-slate-950/75 backdrop-blur-md border border-white/15 rounded-xl px-3.5 py-2 shadow-lg">
          <div className="font-black text-sm text-white tracking-tight">AGS Bus Drive V2</div>
          <div className="text-xs text-slate-300 font-mono">Sim {telemetry.simClock}</div>
        </div>

        {/* Next Signal & Grand Square Countdown */}
        <div className="bg-slate-950/75 backdrop-blur-md border border-white/15 rounded-xl px-4 py-2 shadow-lg text-xs font-semibold text-white flex items-center gap-2">
          {telemetry.signalState === 'clear' ? (
            <span className="text-slate-300">Signals clear</span>
          ) : (
            <>
              <span className={`w-3 h-3 rounded-full shadow-md ${signalDotColor}`} />
              <span>
                {telemetry.signalName ? `${telemetry.signalName}: ` : ''}
                {telemetry.signalState.toUpperCase()}
                {telemetry.signalCountdown > 0 ? ` (${telemetry.signalCountdown}s)` : ''} · {telemetry.signalDist}m
              </span>
            </>
          )}
        </div>

        {/* Right Controls */}
        <div className="pointer-events-auto flex flex-wrap items-center justify-end gap-1.5">
          <button
            onClick={() => setMobileRoutesOpen((v) => !v)}
            className="md:hidden inline-flex items-center gap-1 px-2.5 py-2 rounded-xl bg-slate-950/80 border border-white/15 text-xs font-bold text-white"
          >
            <ListFilter className="w-3.5 h-3.5" /> Routes
          </button>

          <button
            onClick={() => cycleFollowedBus(-1)}
            className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl bg-slate-950/80 hover:bg-slate-800 border border-white/15 text-xs font-bold text-white backdrop-blur-md cursor-pointer"
            title="Prev Bus (B)"
          >
            <ChevronLeft className="w-3.5 h-3.5" /> Bus
          </button>
          <button
            onClick={() => cycleFollowedBus(1)}
            className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl bg-slate-950/80 hover:bg-slate-800 border border-white/15 text-xs font-bold text-white backdrop-blur-md cursor-pointer"
            title="Next Bus (N)"
          >
            Bus <ChevronRight className="w-3.5 h-3.5" />
          </button>

          {/* 6-Mode Camera Selector */}
          <select
            value={cameraMode}
            onChange={(e) => setCameraMode(Number(e.target.value))}
            aria-label="Camera mode"
            className="px-2.5 py-2 rounded-xl bg-slate-950/85 border border-white/15 text-xs font-bold text-white backdrop-blur-md cursor-pointer"
          >
            {CAMERA_MODES.map((m, i) => (
              <option key={m} value={i}>
                {i + 1}. {m}
              </option>
            ))}
          </select>

          {/* Smart Camera Context Pill */}
          {cameraMode === 4 && (
            <div className="px-2.5 py-2 rounded-xl bg-sky-500/20 border border-sky-400/40 text-sky-200 text-xs font-bold flex items-center gap-1.5 backdrop-blur-md">
              <Sparkles className="w-3.5 h-3.5" />
              {telemetry.smartCameraContext}
            </div>
          )}

          {/* Free Camera Quick-Jump Landmarks */}
          {cameraMode === 5 && orbitTargets.length > 0 && (
            <select
              onChange={(e) => {
                const idx = Number(e.target.value);
                if (orbitTargets[idx]) jumpFreeCameraTo(orbitTargets[idx]);
              }}
              defaultValue=""
              className="max-w-[165px] px-2.5 py-2 rounded-xl bg-slate-950/85 border border-amber-400/50 text-xs font-bold text-amber-200 backdrop-blur-md cursor-pointer"
            >
              <option value="" disabled>
                Jump to Hub / Village…
              </option>
              {orbitTargets.map((t, i) => (
                <option key={t.name + i} value={i}>
                  {t.name}
                </option>
              ))}
            </select>
          )}

          {isDrivingMode && (
            <button
              onClick={() => {
                SoundEngine.playClick();
                toggleWipers();
              }}
              className={`px-2.5 py-2 rounded-xl border text-xs font-bold backdrop-blur-md cursor-pointer ${
                wipersOn
                  ? 'bg-emerald-500/90 border-emerald-300 text-slate-950'
                  : 'bg-slate-950/80 hover:bg-slate-800 border-white/15 text-white'
              }`}
              title="Toggle Wipers (V)"
            >
              Wipers
            </button>
          )}

          <button
            onClick={() => {
              SoundEngine.playClick();
              toggleRouteStrips();
            }}
            className={`px-2.5 py-2 rounded-xl border text-xs font-bold backdrop-blur-md cursor-pointer ${
              showRouteStrips
                ? 'bg-sky-500/85 border-sky-300 text-slate-950'
                : 'bg-slate-950/80 hover:bg-slate-800 border-white/15 text-slate-300'
            }`}
            title="Toggle Visual Lane Guides"
          >
            Guides
          </button>

          <button
            onClick={togglePause}
            className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-slate-950/80 hover:bg-slate-800 border border-white/15 text-xs font-bold text-white backdrop-blur-md cursor-pointer"
          >
            {paused ? <Play className="w-3.5 h-3.5 text-emerald-400" /> : <Pause className="w-3.5 h-3.5" />}
            {paused ? 'Resume' : 'Pause'}
          </button>

          <select
            value={simSpeed}
            onChange={(e) => setSimSpeed(Number(e.target.value))}
            aria-label="Simulation speed"
            className="px-2.5 py-2 rounded-xl bg-slate-950/85 border border-white/15 text-xs font-bold text-white backdrop-blur-md cursor-pointer"
          >
            <option value={1}>1x</option>
            <option value={2}>2x</option>
            <option value={5}>5x</option>
            <option value={10}>10x</option>
          </select>

          <button
            onClick={cycleTimeOfDay}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-950/80 hover:bg-slate-800 border border-white/15 text-xs font-bold text-white backdrop-blur-md cursor-pointer"
          >
            {envIcons[timeOfDay]}
            {envLabels[timeOfDay]}
          </button>

          {isDrivingMode && (
            <button
              onClick={() => {
                SoundEngine.playHorn();
                pushToast('HONK!', '#fde047');
              }}
              className="px-2.5 py-2 rounded-xl bg-amber-400/90 hover:bg-amber-300 text-slate-950 text-xs font-black cursor-pointer"
              title="Horn (X)"
            >
              <Megaphone className="w-3.5 h-3.5" />
            </button>
          )}

          <button
            onClick={() => {
              updateConfig({ audioEnabled: !audioEnabled }, true);
              SoundEngine.setSettings(!audioEnabled, masterVolume);
            }}
            className="p-2 rounded-xl bg-slate-950/80 hover:bg-slate-800 border border-white/15 text-white backdrop-blur-md cursor-pointer"
          >
            {audioEnabled ? <Volume2 className="w-4 h-4 text-amber-400" /> : <VolumeX className="w-4 h-4 text-slate-400" />}
          </button>

          <button
            onClick={() => {
              SoundEngine.stopEngine();
              exitToHome();
            }}
            className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-slate-950/80 hover:bg-slate-800 border border-white/15 text-xs font-bold text-white backdrop-blur-md cursor-pointer"
          >
            <Home className="w-3.5 h-3.5" /> Home
          </button>
        </div>
      </div>

      {/* Left Live Route Filter (All / City / Intercity) */}
      <div
        className={`pointer-events-auto absolute left-3.5 top-20 w-68 max-h-[56vh] overflow-y-auto bg-slate-950/75 backdrop-blur-md border border-white/15 rounded-2xl p-3 text-xs shadow-xl ${
          mobileRoutesOpen ? 'block' : 'hidden md:block'
        }`}
      >
        <div className="flex items-center justify-between mb-2">
          <span className="font-bold text-white text-sm">Fleet Services</span>
          {routeFilter && (
            <button
              onClick={() => setRouteFilter(null)}
              className="px-2 py-0.5 rounded bg-white/15 text-[11px] font-semibold text-white cursor-pointer"
            >
              Clear
            </button>
          )}
        </div>
        <div className="grid grid-cols-3 gap-1 mb-2.5">
          {(['all', 'city', 'intercity'] as const).map((cat) => (
            <button
              key={cat}
              onClick={() => setCategoryFilter(cat)}
              className={`py-1 rounded-lg text-[11px] font-bold uppercase cursor-pointer ${
                categoryFilter === cat ? 'bg-amber-400 text-slate-950' : 'bg-white/10 text-slate-300'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        <div className="space-y-2">
          {routes
            .filter((r) => categoryFilter === 'all' || r.category === categoryFilter)
            .map((r) => {
              const active = routeFilter === r.id;
              return (
                <div
                  key={r.id}
                  onClick={() => setRouteFilter(r.id)}
                  style={{ borderLeftColor: r.color, borderLeftWidth: '5px' }}
                  className={`rounded-xl p-2.5 cursor-pointer transition border ${
                    active ? 'bg-white/20 border-white/35' : 'bg-white/5 border-white/5 hover:bg-white/10'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-white text-xs">{r.id}</span>
                    <span className="text-[10px] uppercase text-slate-300">{r.category}</span>
                  </div>
                  <div className="text-[10px] text-slate-300 mb-1.5 truncate">
                    {r.stops[0]?.name} ⇄ {r.stops[r.stops.length - 1]?.name}
                  </div>
                  <div
                    className="flex items-center gap-1.5 text-[11px] text-slate-300"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <span>Start</span>
                    <button
                      onClick={() => adjustRouteFleet(r.id, true, -1, true)}
                      className="w-5 h-5 rounded bg-black/50 border border-white/20 font-bold text-white cursor-pointer"
                    >
                      −
                    </button>
                    <b className="w-3 text-center text-white">{r.fleetStart}</b>
                    <button
                      onClick={() => adjustRouteFleet(r.id, true, 1, true)}
                      className="w-5 h-5 rounded bg-black/50 border border-white/20 font-bold text-white cursor-pointer"
                    >
                      +
                    </button>
                    <span className="ml-1">End</span>
                    <button
                      onClick={() => adjustRouteFleet(r.id, false, -1, true)}
                      className="w-5 h-5 rounded bg-black/50 border border-white/20 font-bold text-white cursor-pointer"
                    >
                      −
                    </button>
                    <b className="w-3 text-center text-white">{r.fleetEnd}</b>
                    <button
                      onClick={() => adjustRouteFleet(r.id, false, 1, true)}
                      className="w-5 h-5 rounded bg-black/50 border border-white/20 font-bold text-white cursor-pointer"
                    >
                      +
                    </button>
                  </div>
                </div>
              );
            })}
        </div>
      </div>

      {/* Expandable Regional Minimap */}
      <div className="hidden md:block pointer-events-auto absolute right-3.5 top-20">
        <div className="relative rounded-2xl bg-slate-950/75 backdrop-blur-md border border-white/15 shadow-xl overflow-hidden">
          <canvas
            ref={mmRef}
            width={minimapExpanded ? 310 : 204}
            height={minimapExpanded ? 240 : 156}
            className="block"
          />
          <button
            onClick={() => setMinimapExpanded((v) => !v)}
            className="absolute top-2 right-2 p-1 rounded-lg bg-slate-900/80 border border-white/15 text-slate-200 hover:text-white cursor-pointer"
            title={minimapExpanded ? 'Collapse Minimap' : 'Expand Regional Map'}
          >
            {minimapExpanded ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>
          <div className="absolute bottom-1.5 left-2 text-[10px] font-semibold text-slate-300 flex items-center gap-1 pointer-events-none">
            <Compass className="w-3 h-3 text-amber-400" /> 3.6 km Region
          </div>
        </div>
      </div>

      {/* Center Toasts */}
      <div className="fixed left-1/2 top-1/3 -translate-x-1/2 -translate-y-1/2 flex flex-col items-center gap-2 pointer-events-none">
        {toasts.map((t) => (
          <div
            key={t.id}
            style={{ color: t.color }}
            className="text-xl sm:text-3xl font-black tracking-tight drop-shadow-[0_2px_10px_rgba(0,0,0,0.85)] bg-slate-950/55 px-4 py-1 rounded-full backdrop-blur-sm"
          >
            {t.text}
          </div>
        ))}
      </div>

      {/* Bottom-Right Telemetry, Transmission & Indicators */}
      <div className="absolute right-3.5 bottom-24 md:bottom-4 bg-slate-950/80 backdrop-blur-md border border-white/15 rounded-2xl p-3.5 shadow-2xl min-w-[270px] text-right">
        <div className="flex items-center justify-between gap-3">
          {/* Gear & Indicators */}
          <div className="flex items-center gap-2">
            <span
              className={`px-2 py-0.5 rounded-md text-xs font-black ${
                telemetry.gear === 'R'
                  ? 'bg-rose-500 text-white'
                  : telemetry.gear === 'N'
                  ? 'bg-amber-400 text-slate-950'
                  : 'bg-emerald-500 text-slate-950'
              }`}
            >
              {telemetry.gear}
            </span>
            <span
              className={`text-sm font-black ${
                telemetry.leftIndicator || telemetry.hazards ? 'text-emerald-400 animate-pulse' : 'text-slate-600'
              }`}
            >
              ◀
            </span>
            <span
              className={`text-sm font-black ${
                telemetry.rightIndicator || telemetry.hazards ? 'text-emerald-400 animate-pulse' : 'text-slate-600'
              }`}
            >
              ▶
            </span>
          </div>

          <div className="flex items-baseline gap-1">
            <span className="text-4xl font-black font-mono text-white leading-none">
              {String(telemetry.speedKmh).padStart(3, '0')}
            </span>
            <span className="text-xs text-slate-300">km/h</span>
          </div>
        </div>

        <div className="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden my-2">
          <div
            className="h-full bg-gradient-to-r from-emerald-400 via-amber-400 to-rose-500 transition-all duration-150"
            style={{ width: `${speedPct}%` }}
          />
        </div>

        {/* Status Pills */}
        <div className="flex flex-wrap justify-end gap-1.5 mb-2">
          {telemetry.handbrake && (
            <span className="px-2 py-0.5 rounded bg-rose-500/25 border border-rose-400/50 text-rose-200 text-[10px] font-bold">
              PARK BRAKE
            </span>
          )}
          <span
            className={`px-2 py-0.5 rounded text-[10px] font-bold ${
              telemetry.doorsOpen ? 'bg-sky-500/25 text-sky-200 border border-sky-400/40' : 'bg-white/5 text-slate-400'
            }`}
          >
            DOORS {telemetry.doorsOpen ? 'OPEN' : 'SHUT'}
          </span>
          <span
            className={`px-2 py-0.5 rounded text-[10px] font-bold ${
              telemetry.kneeling ? 'bg-amber-500/25 text-amber-200 border border-amber-400/40' : 'bg-white/5 text-slate-400'
            }`}
          >
            KNEEL
          </span>
          <span
            className={`px-2 py-0.5 rounded text-[10px] font-bold ${
              telemetry.lightsOn ? 'bg-yellow-500/25 text-yellow-200 border border-yellow-400/40' : 'bg-white/5 text-slate-400'
            }`}
          >
            LIGHTS
          </span>
        </div>

        <div className="text-xs text-slate-200 font-medium">
          Pax <b className="text-white">{telemetry.passengers}/{telemetry.capacity}</b>
          {isDrivingMode && (
            <>
              {' '}· Score <b className="text-amber-400">{telemetry.score}</b>
            </>
          )}
        </div>

        <div className="text-xs text-sky-300 mt-0.5 font-semibold">
          {telemetry.isHalted
            ? `${telemetry.bayStepLabel} · ${telemetry.haltRemaining}s`
            : `${telemetry.routeLabel} · Next: ${telemetry.nextStopName} (${telemetry.nextStopDist}m)`}
        </div>

        <div className="hidden md:block text-[10px] text-slate-400 mt-1.5">
          W/S A/D Space · R/G Gear · F Brake · Q/Shift+E/H Signals · K Doors · L Lights · V Wipers · 1–6 Cam
        </div>
      </div>

      {/* Mobile Touch Controls */}
      {isDrivingMode && (
        <div className="md:hidden pointer-events-auto fixed left-3 right-3 bottom-3 flex justify-between items-end">
          <div className="flex gap-2">
            <button
              onPointerDown={(e) => {
                e.preventDefault();
                setKey('a', true);
              }}
              onPointerUp={() => setKey('a', false)}
              onPointerLeave={() => setKey('a', false)}
              onPointerCancel={() => setKey('a', false)}
              className="w-16 h-16 rounded-2xl bg-slate-950/80 border border-white/25 text-white text-2xl font-bold touch-none"
            >
              ◀
            </button>
            <button
              onPointerDown={(e) => {
                e.preventDefault();
                setKey('d', true);
              }}
              onPointerUp={() => setKey('d', false)}
              onPointerLeave={() => setKey('d', false)}
              onPointerCancel={() => setKey('d', false)}
              className="w-16 h-16 rounded-2xl bg-slate-950/80 border border-white/25 text-white text-2xl font-bold touch-none"
            >
              ▶
            </button>
          </div>
          <div className="flex gap-2">
            <button
              onPointerDown={(e) => {
                e.preventDefault();
                setKey('s', true);
              }}
              onPointerUp={() => setKey('s', false)}
              onPointerLeave={() => setKey('s', false)}
              onPointerCancel={() => setKey('s', false)}
              className="w-16 h-16 rounded-2xl bg-slate-950/80 border border-white/25 text-white text-2xl font-bold touch-none"
            >
              ▼
            </button>
            <button
              onPointerDown={(e) => {
                e.preventDefault();
                setKey('w', true);
              }}
              onPointerUp={() => setKey('w', false)}
              onPointerLeave={() => setKey('w', false)}
              onPointerCancel={() => setKey('w', false)}
              className="w-16 h-16 rounded-2xl bg-amber-400 text-slate-950 text-2xl font-black touch-none"
            >
              ▲
            </button>
          </div>
        </div>
      )}

      {/* Trip Complete Modal */}
      {tripSummary && (
        <div className="pointer-events-auto fixed inset-0 z-40 bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-white/15 rounded-3xl p-7 max-w-md w-full text-center shadow-2xl space-y-5">
            <div className="inline-block px-3 py-1 rounded-full bg-amber-400/20 text-amber-300 text-xs font-bold uppercase tracking-wider">
              {tripSummary.category === 'city' ? 'City Line' : 'Intercity Express'} Complete
            </div>
            <h2 className="text-3xl font-black text-white">{tripSummary.routeId}</h2>
            <div className="grid grid-cols-3 gap-3 text-center">
              <div className="bg-slate-950/80 rounded-2xl p-3 border border-white/10">
                <div className="text-xs text-slate-400">Score</div>
                <div className="text-2xl font-black text-amber-400">{tripSummary.score}</div>
              </div>
              <div className="bg-slate-950/80 rounded-2xl p-3 border border-white/10">
                <div className="text-xs text-slate-400">Served</div>
                <div className="text-2xl font-black text-emerald-400">{tripSummary.passengersServed}</div>
              </div>
              <div className="bg-slate-950/80 rounded-2xl p-3 border border-white/10">
                <div className="text-xs text-slate-400">Violations</div>
                <div className="text-2xl font-black text-rose-400">{tripSummary.violations}</div>
              </div>
            </div>
            <div className="flex gap-3 pt-2">
              <button
                onClick={() => startSimulation(true, defaultCamera)}
                className="flex-1 inline-flex items-center justify-center gap-2 py-3 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-sm cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" /> Drive Again
              </button>
              <button
                onClick={exitToHome}
                className="flex-1 py-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-bold text-sm cursor-pointer"
              >
                Home
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
