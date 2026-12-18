import React, { useEffect, useRef } from 'react';
import gsap from 'gsap';
import {
  Bus,
  Compass,
  Play,
  Sliders,
  Sun,
  Sunset,
  Moon,
  Volume2,
  VolumeX,
  Eye,
  Palette,
  MapPin,
} from 'lucide-react';
import { BUS_ARCHETYPES, PAINT_SCHEMES } from '../../store/constants';
import { useConfigStore } from '../../store/useConfigStore';
import { useGameStore } from '../../store/useGameStore';
import { SoundEngine } from '../../engine/audio/SoundEngine';
import { RouteDef, TimeOfDay } from '../../types/game';

export const HomeScreen: React.FC = () => {
  const routes = useGameStore((s) => s.routes);
  const selectedRouteId = useGameStore((s) => s.selectedRouteId);
  const timeOfDay = useGameStore((s) => s.timeOfDay);
  const selectRoute = useGameStore((s) => s.selectRoute);
  const setTimeOfDay = useGameStore((s) => s.setTimeOfDay);
  const setScreen = useGameStore((s) => s.setScreen);
  const startSimulation = useGameStore((s) => s.startSimulation);

  const busModel = useConfigStore((s) => s.busModel);
  const paintScheme = useConfigStore((s) => s.paintScheme);
  const customColors = useConfigStore((s) => s.customColors);
  const colorBody = useConfigStore((s) => s.colorBody);
  const colorRoof = useConfigStore((s) => s.colorRoof);
  const colorStripe = useConfigStore((s) => s.colorStripe);
  const defaultCamera = useConfigStore((s) => s.defaultCamera);
  const audioEnabled = useConfigStore((s) => s.audioEnabled);
  const updateConfig = useConfigStore((s) => s.updateConfig);

  const mainRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!mainRef.current) return;
    gsap.fromTo(
      mainRef.current.querySelectorAll('.home-stagger'),
      { y: 16, opacity: 0 },
      { y: 0, opacity: 1, duration: 0.45, stagger: 0.06, ease: 'power3.out' }
    );
  }, []);

  const cityRoutes = routes.filter((r) => r.category === 'city');
  const intercityRoutes = routes.filter((r) => r.category === 'intercity');
  const selectedRoute = routes.find((r) => r.id === selectedRouteId) || routes[0];

  const handleSelectRoute = (r: RouteDef) => {
    SoundEngine.playClick();
    selectRoute(r.id);
    // Automatically align bus model to route category
    updateConfig({ busModel: r.busModel ?? (r.category === 'city' ? 0 : 2) }, true);
  };

  const renderRouteCard = (r: RouteDef) => {
    const active = r.id === selectedRoute?.id;
    const startName = r.stops[0]?.name || r.fromTerminalId;
    const endName = r.stops[r.stops.length - 1]?.name || r.toTerminalId;
    return (
      <button
        key={r.id}
        onClick={() => handleSelectRoute(r)}
        style={{ borderLeftColor: r.color, borderLeftWidth: '6px' }}
        className={`text-left rounded-xl p-4 transition-all border backdrop-blur-md cursor-pointer ${
          active
            ? 'bg-slate-800/95 border-amber-400/80 ring-2 ring-amber-400/40 -translate-y-0.5 shadow-xl'
            : 'bg-slate-900/75 border-white/10 hover:border-white/25 hover:-translate-y-0.5'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="font-extrabold text-white text-sm sm:text-base">{r.id}</span>
          <span
            className="text-[11px] font-bold px-2 py-0.5 rounded-full text-slate-950"
            style={{ backgroundColor: r.color }}
          >
            {Math.round(r.speed * 3.6)} km/h
          </span>
        </div>
        <div className="text-xs text-slate-300 mt-1 font-medium flex items-center gap-1.5">
          <MapPin className="w-3.5 h-3.5 text-amber-400 shrink-0" />
          <span className="truncate">
            {startName} ⇄ {endName}
          </span>
        </div>
        <div className="relative flex items-center justify-between my-3 px-1">
          <div
            className="absolute left-2 right-2 h-0.5 top-1/2 -translate-y-1/2 opacity-80"
            style={{ backgroundColor: r.color }}
          />
          {r.stops.map((_, idx) => (
            <span
              key={idx}
              className="relative z-10 w-2.5 h-2.5 rounded-full bg-slate-950 border-2"
              style={{ borderColor: r.color }}
            />
          ))}
        </div>
        <div className="text-[11px] text-slate-400">
          {r.fleetStart + r.fleetEnd} buses · every {r.dispatchFreq}s · {r.stops.length} stops
        </div>
      </button>
    );
  };

  const envs: { id: TimeOfDay; label: string; icon: React.ReactNode }[] = [
    { id: 0, label: 'Day', icon: <Sun className="w-4 h-4" /> },
    { id: 1, label: 'Golden Hour', icon: <Sunset className="w-4 h-4" /> },
    { id: 2, label: 'Night', icon: <Moon className="w-4 h-4" /> },
  ];

  return (
    <div className="fixed inset-0 overflow-y-auto bg-slate-950 text-slate-100 flex flex-col">
      {/* Scenic Header */}
      <div className="relative h-48 shrink-0 overflow-hidden border-b border-white/10 bg-gradient-to-br from-slate-900 via-slate-900 to-sky-950">
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_75%_25%,rgba(245,158,11,0.18),transparent_55%)]" />
        <header className="relative z-10 max-w-7xl mx-auto px-5 pt-6 flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-2 px-2.5 py-0.5 rounded-full bg-amber-400/15 border border-amber-300/35 text-amber-300 text-[11px] font-bold tracking-wider uppercase mb-2">
              <Compass className="w-3.5 h-3.5" /> 3.6 km Regional Metro Simulator · V2
            </div>
            <h1 className="text-3xl sm:text-4xl font-black tracking-tight text-white">
              AGS Bus Drive
              <span className="block text-sm font-medium text-slate-300 mt-1">
                Metro City Services, Intercity Mini-Bus Lines, Grand Dynamic Squares & Recessed Bus Bays
              </span>
            </h1>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              onClick={() => {
                updateConfig({ audioEnabled: !audioEnabled }, true);
                SoundEngine.setSettings(!audioEnabled, useConfigStore.getState().masterVolume);
              }}
              className="p-2.5 rounded-xl bg-slate-900/80 hover:bg-slate-800 border border-white/15 text-slate-100 backdrop-blur-md transition cursor-pointer"
              title={audioEnabled ? 'Mute Audio' : 'Enable Audio'}
            >
              {audioEnabled ? <Volume2 className="w-5 h-5 text-amber-400" /> : <VolumeX className="w-5 h-5 text-slate-400" />}
            </button>

            <button
              onClick={() => {
                SoundEngine.playClick();
                setScreen('admin');
              }}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-900/85 hover:bg-slate-800 border border-white/20 text-white font-bold text-sm backdrop-blur-md transition shadow-lg cursor-pointer"
            >
              <Sliders className="w-4 h-4 text-amber-400" />
              Command Centre
            </button>
          </div>
        </header>
      </div>

      {/* Main Content */}
      <main ref={mainRef} className="max-w-7xl w-full mx-auto px-5 py-6 space-y-6 flex-1">
        {/* Category 1: City Bus Services */}
        <section className="home-stagger">
          <div className="flex items-center justify-between mb-2.5">
            <h2 className="text-xs font-extrabold uppercase tracking-wider text-sky-400">
              Category 1 · City Bus Services (Full-Size 12m–12.5m Metro Fleet)
            </h2>
            <span className="text-xs text-slate-400">{cityRoutes.length} city lines</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {cityRoutes.map(renderRouteCard)}
          </div>
        </section>

        {/* Category 2: Intercity Mini-Bus Services */}
        <section className="home-stagger">
          <div className="flex items-center justify-between mb-2.5">
            <h2 className="text-xs font-extrabold uppercase tracking-wider text-purple-400">
              Category 2 · Intercity Mini-Bus Services (7.2m–8m Regional & Village Lines)
            </h2>
            <span className="text-xs text-slate-400">{intercityRoutes.length} regional lines</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {intercityRoutes.map(renderRouteCard)}
          </div>
        </section>

        {/* Fleet Selection & Livery */}
        <section className="home-stagger">
          <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-400 mb-2.5">
            Fleet Vehicle Class ({selectedRoute?.category === 'intercity' ? 'Intercity Mini-Bus Compatible' : 'City Bus Compatible'})
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            {BUS_ARCHETYPES.map((arch, i) => {
              const active = i === busModel;
              const matchesCat = !selectedRoute || arch.category === selectedRoute.category;
              return (
                <button
                  key={arch.id}
                  onClick={() => {
                    SoundEngine.playClick();
                    updateConfig({ busModel: i }, true);
                  }}
                  className={`text-left rounded-xl p-3.5 border transition-all cursor-pointer ${
                    active
                      ? 'bg-slate-800/95 border-amber-400 ring-2 ring-amber-400/40 -translate-y-0.5 shadow-xl'
                      : 'bg-slate-900/75 border-white/10 hover:border-white/25'
                  } ${!matchesCat ? 'opacity-55' : ''}`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-white text-sm flex items-center gap-1.5">
                      <Bus className="w-4 h-4 text-amber-400" />
                      {arch.name}
                    </span>
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-full uppercase ${
                        arch.category === 'city'
                          ? 'bg-sky-500/20 text-sky-300'
                          : 'bg-purple-500/20 text-purple-300'
                      }`}
                    >
                      {arch.category}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-300 mt-1.5 leading-relaxed">{arch.description}</p>
                  <div className="text-[11px] text-slate-400 mt-2 font-mono">
                    Top {Math.round(arch.topSpeed * 3.6)} km/h · {arch.capacity} pax · {arch.length}m
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Livery + Time of Day + Launch */}
        <section className="home-stagger grid grid-cols-1 lg:grid-cols-12 gap-5 pb-6">
          <div className="lg:col-span-7 bg-slate-900/75 border border-white/10 rounded-2xl p-4">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-400 flex items-center gap-2">
                <Palette className="w-4 h-4 text-amber-400" /> 3-Tone Livery & Paint Scheme
              </h2>
              <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={customColors}
                  onChange={(e) => updateConfig({ customColors: e.target.checked }, true)}
                  className="accent-amber-400"
                />
                Custom Livery
              </label>
            </div>
            <div className="flex flex-wrap gap-2">
              {PAINT_SCHEMES.map((sch, i) => {
                const active = !customColors && i === paintScheme;
                return (
                  <button
                    key={sch.name}
                    title={sch.name}
                    onClick={() => {
                      SoundEngine.playClick();
                      updateConfig({ paintScheme: i, customColors: false }, true);
                    }}
                    style={{
                      background: `linear-gradient(135deg, ${sch.body} 50%, ${sch.roof} 50% 78%, ${sch.stripe} 78%)`,
                    }}
                    className={`w-9 h-9 rounded-full border-2 transition cursor-pointer ${
                      active ? 'border-white ring-2 ring-amber-400 scale-110' : 'border-slate-700 hover:scale-105'
                    }`}
                  />
                );
              })}
            </div>
            <div className="grid grid-cols-3 gap-2.5 mt-3.5 pt-3 border-t border-white/10">
              <label className="text-xs text-slate-400 flex items-center justify-between bg-slate-950/60 px-3 py-1.5 rounded-lg border border-white/10">
                <span>Body</span>
                <input
                  type="color"
                  value={colorBody}
                  onChange={(e) => updateConfig({ colorBody: e.target.value, customColors: true }, true)}
                  className="w-6 h-6 bg-transparent border-0 cursor-pointer"
                />
              </label>
              <label className="text-xs text-slate-400 flex items-center justify-between bg-slate-950/60 px-3 py-1.5 rounded-lg border border-white/10">
                <span>Roof</span>
                <input
                  type="color"
                  value={colorRoof}
                  onChange={(e) => updateConfig({ colorRoof: e.target.value, customColors: true }, true)}
                  className="w-6 h-6 bg-transparent border-0 cursor-pointer"
                />
              </label>
              <label className="text-xs text-slate-400 flex items-center justify-between bg-slate-950/60 px-3 py-1.5 rounded-lg border border-white/10">
                <span>Stripe</span>
                <input
                  type="color"
                  value={colorStripe}
                  onChange={(e) => updateConfig({ colorStripe: e.target.value, customColors: true }, true)}
                  className="w-6 h-6 bg-transparent border-0 cursor-pointer"
                />
              </label>
            </div>
          </div>

          <div className="lg:col-span-5 bg-slate-900/75 border border-white/10 rounded-2xl p-4 flex flex-col justify-between">
            <div>
              <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-400 mb-3">
                Atmosphere & Time of Day
              </h2>
              <div className="grid grid-cols-3 gap-2">
                {envs.map((env) => (
                  <button
                    key={env.id}
                    onClick={() => {
                      SoundEngine.playClick();
                      setTimeOfDay(env.id);
                    }}
                    className={`flex items-center justify-center gap-1.5 py-2.5 px-2 rounded-xl border text-xs font-bold transition cursor-pointer ${
                      timeOfDay === env.id
                        ? 'bg-amber-400 text-slate-950 border-amber-300 shadow'
                        : 'bg-slate-950/70 text-slate-200 border-white/10 hover:border-white/25'
                    }`}
                  >
                    {env.icon}
                    {env.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-4">
              <button
                onClick={() => {
                  SoundEngine.playClick();
                  startSimulation(false, 5); // Free/Bird's-Eye or Default
                }}
                className="flex items-center justify-center gap-2 py-3.5 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 border border-white/15 text-white font-bold text-sm transition cursor-pointer"
              >
                <Eye className="w-4 h-4 text-sky-400" />
                Watch Live World
              </button>
              <button
                onClick={() => {
                  SoundEngine.playClick();
                  startSimulation(true, defaultCamera);
                }}
                className="flex items-center justify-center gap-2 py-3.5 px-4 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-sm transition shadow-lg shadow-amber-500/20 cursor-pointer"
              >
                <Play className="w-4 h-4 fill-current" />
                Drive Selected Route
              </button>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
};
