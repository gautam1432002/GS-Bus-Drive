import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Bus,
  Building2,
  Check,
  Disc,
  DoorOpen,
  Lightbulb,
  MapPin,
  Route,
  Sliders,
  Sparkles,
} from 'lucide-react';
import { useConfigStore } from '../../store/useConfigStore';
import { useGameStore } from '../../store/useGameStore';
import { useMapStore } from '../../store/useMapStore';
import { SoundEngine } from '../../engine/audio/SoundEngine';
import { computeDirectedPathForStops, validateRoute } from '../../engine/sim/RouteValidator';
import { BUS_BAYS, RoadStopSnapResult } from '../../engine/world/BusBayBuilder';
import { EDGE_MAP } from '../../engine/world/WorldGraph';
import { RouteCategory, RouteDef, RouteStopRef } from '../../types/game';
import { ShowroomPreview } from '../canvas/ShowroomPreview';
import { TacticalMapCanvas } from './TacticalMapCanvas';
import { RouteDirectoryTab } from './tabs/RouteDirectoryTab';
import { RouteEditorTab } from './tabs/RouteEditorTab';
import { TerminalsTab } from './tabs/TerminalsTab';
import { ShowroomTab } from './tabs/ShowroomTab';
import { WorldSettingsTab } from './tabs/WorldSettingsTab';

type AdminTab = 'city' | 'intercity' | 'terminals' | 'showroom' | 'world';
type StudioView = 'directory' | 'editor';

function makeBlankRoute(category: RouteCategory): RouteDef {
  return {
    id: '',
    routeNumber: '',
    name: '',
    active: true,
    category,
    directionMode: 'bidirectional',
    turnaroundMode: 'terminal',
    color: category === 'city' ? '#0ea5e9' : '#a855f7',
    busModel: category === 'city' ? 0 : 2,
    speed: category === 'city' ? 16 : 21,
    fromTerminalId: 'west',
    toTerminalId: 'east',
    stops: [],
    nodePath: [],
    turnaroundWait: 8,
    fleetStart: 1,
    fleetEnd: 1,
    dispatchFreq: 15,
    haltDuration: 5,
  };
}

function withRecomputedStops(prev: RouteDef, nextStops: RouteStopRef[]): RouteDef {
  const { nodePath } = computeDirectedPathForStops(nextStops);
  const enabled = nextStops.filter((s) => s.enabled !== false);
  const firstTerm = enabled[0]?.kind === 'terminal' ? enabled[0].id : prev.fromTerminalId;
  const lastTerm =
    enabled[enabled.length - 1]?.kind === 'terminal'
      ? enabled[enabled.length - 1].id
      : prev.toTerminalId;
  return { ...prev, stops: nextStops, nodePath, fromTerminalId: firstTerm, toTerminalId: lastTerm };
}

export const CommandCentre: React.FC = () => {
  const setScreen = useGameStore((s) => s.setScreen);
  const routes = useGameStore((s) => s.routes);
  const upsertRoute = useGameStore((s) => s.upsertRoute);
  const duplicateRoute = useGameStore((s) => s.duplicateRoute);
  const toggleRouteActive = useGameStore((s) => s.toggleRouteActive);
  const deleteRoute = useGameStore((s) => s.deleteRoute);
  const resetDefaultRoutes = useGameStore((s) => s.resetDefaultRoutes);
  const adjustRouteFleet = useGameStore((s) => s.adjustRouteFleet);
  const syncBayRefAcrossRoutes = useGameStore((s) => s.syncBayRefAcrossRoutes);

  const showroomSpinWheels = useGameStore((s) => s.showroomSpinWheels);
  const showroomDoorsOpen = useGameStore((s) => s.showroomDoorsOpen);
  const showroomLightsOn = useGameStore((s) => s.showroomLightsOn);
  const setShowroomSpinWheels = useGameStore((s) => s.setShowroomSpinWheels);
  const setShowroomDoorsOpen = useGameStore((s) => s.setShowroomDoorsOpen);
  const setShowroomLightsOn = useGameStore((s) => s.setShowroomLightsOn);

  const cfg = useConfigStore();
  const mapStore = useMapStore();

  const [tab, setTab] = useState<AdminTab>('city');
  const [studioView, setStudioView] = useState<StudioView>('directory');
  const [dirSearch, setDirSearch] = useState('');
  const [dirStatusFilter, setDirStatusFilter] = useState<'all' | 'active' | 'disabled'>('all');

  const [edited, setEdited] = useState<RouteDef>(() => makeBlankRoute('city'));
  const [isExisting, setIsExisting] = useState(false);
  const [originalRouteId, setOriginalRouteId] = useState<string | undefined>(undefined);
  const [inspectedRouteId, setInspectedRouteId] = useState<string | null>(null);
  const [statusFeedback, setStatusFeedback] = useState<string>('');

  const [mapMode, setMapMode] = useState<'select-stop' | 'place-stop'>('select-stop');
  const [placeTargetBayId, setPlaceTargetBayId] = useState<string>('__new__');
  const [customStopName, setCustomStopName] = useState<string>('Custom Curb Stop');
  const [placeSide, setPlaceSide] = useState<1 | -1 | 'auto'>('auto');
  const [focusTarget, setFocusTarget] = useState<{ x: number; z: number; nonce: number } | null>(null);
  const [selectedTerminalId, setSelectedTerminalId] = useState<string>('north');

  const activeCategory: RouteCategory = tab === 'intercity' ? 'intercity' : 'city';

  const panMapTo = (x: number, z: number) => setFocusTarget({ x, z, nonce: Date.now() + Math.random() });

  const switchTab = (next: AdminTab) => {
    SoundEngine.playClick();
    setTab(next);
    setMapMode('select-stop');
    setStatusFeedback('');
    if (next === 'city' || next === 'intercity') {
      setStudioView('directory');
      setInspectedRouteId(null);
    }
  };

  const startNewRoute = (cat: RouteCategory) => {
    SoundEngine.playClick();
    const blank = makeBlankRoute(cat);
    const num = `${cat === 'city' ? 'C' : 'IC-'}${routes.filter((r) => r.category === cat).length + 1}`;
    blank.routeNumber = num;
    blank.id = `${num} New Service`;
    setEdited(blank);
    setIsExisting(false);
    setOriginalRouteId(undefined);
    setStudioView('editor');
    setMapMode('select-stop');
    setStatusFeedback('');
  };

  const startEditRoute = (r: RouteDef) => {
    SoundEngine.playClick();
    const copy: RouteDef = JSON.parse(JSON.stringify(r));
    if (!copy.directionMode) copy.directionMode = 'bidirectional';
    if (!copy.turnaroundMode) copy.turnaroundMode = 'terminal';
    setEdited(withRecomputedStops(copy, copy.stops));
    setIsExisting(true);
    setOriginalRouteId(r.id);
    setStudioView('editor');
    setMapMode('select-stop');
    setStatusFeedback('');
  };

  const liveValidation = useMemo(
    () => validateRoute(edited, routes, isExisting, originalRouteId),
    [edited, routes, isExisting, originalRouteId]
  );

  const directoryValidations = useMemo(() => {
    const map = new Map<string, ReturnType<typeof validateRoute>>();
    for (const r of routes) map.set(r.id, validateRoute(r, routes, true, r.id));
    return map;
  }, [routes]);

  const directoryRoutes = useMemo(() => {
    const q = dirSearch.trim().toLowerCase();
    return routes.filter((r) => {
      if (r.category !== activeCategory) return false;
      const isAct = r.active !== false;
      if (dirStatusFilter === 'active' && !isAct) return false;
      if (dirStatusFilter === 'disabled' && isAct) return false;
      if (q) {
        const hay = `${r.id} ${r.routeNumber || ''} ${r.name || ''} ${r.stops.map((s) => s.name).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [routes, activeCategory, dirSearch, dirStatusFilter]);

  const inspectedRoute = useMemo(
    () => routes.find((r) => r.id === inspectedRouteId),
    [routes, inspectedRouteId]
  );
  const inspectedValidation = useMemo(
    () => (inspectedRoute ? validateRoute(inspectedRoute, routes, true, inspectedRoute.id) : null),
    [inspectedRoute, routes]
  );

  const handleSelectStopOnMap = (stop: RouteStopRef) => {
    if (studioView !== 'editor') return;
    const last = edited.stops[edited.stops.length - 1];
    if (last && last.id === stop.id) return;
    SoundEngine.playClick();
    setEdited((prev) => withRecomputedStops(prev, [...prev.stops, { ...stop, enabled: true }]));
    setStatusFeedback('');
  };

  const handlePlaceRoadStop = (snap: RoadStopSnapResult) => {
    if (!snap.valid) {
      setStatusFeedback(snap.reason || 'Invalid roadside bay location.');
      return;
    }
    const edge = EDGE_MAP.get(snap.edgeId);
    const anchorNodeId = edge ? (snap.side === 1 ? edge.to : edge.from) : '';

    if (placeTargetBayId === '__new__') {
      const label = customStopName.trim() || `Custom Stop (${snap.district})`;
      const newId = `custom_${Date.now().toString(36)}`;
      mapStore.addCustomBusStop({
        id: newId,
        name: label,
        edgeId: snap.edgeId,
        side: snap.side,
        tCenter: snap.tCenter,
        categoryHint: edited.category,
      });
      if (studioView === 'editor' && anchorNodeId) {
        setEdited((prev) =>
          withRecomputedStops(prev, [
            ...prev.stops,
            { kind: 'bay', id: newId, nodeId: anchorNodeId, name: label, enabled: true },
          ])
        );
      }
      SoundEngine.playClick();
      setStatusFeedback(`Placed custom stop "${label}" cleanly along ${snap.district} road.`);
      setMapMode('select-stop');
    } else {
      const existingBay = BUS_BAYS.find((b) => b.id === placeTargetBayId);
      const nextName = existingBay?.name || 'Moved Stop';
      mapStore.repositionBusStop(placeTargetBayId, {
        name: nextName,
        edgeId: snap.edgeId,
        side: snap.side,
        tCenter: snap.tCenter,
        categoryHint: existingBay?.categoryHint || 'both',
      });
      if (anchorNodeId) {
        syncBayRefAcrossRoutes(placeTargetBayId, anchorNodeId, nextName);
        setEdited((prev) =>
          withRecomputedStops(
            prev,
            prev.stops.map((st) =>
              st.kind === 'bay' && st.id === placeTargetBayId
                ? { ...st, nodeId: anchorNodeId, name: nextName }
                : st
            )
          )
        );
      }
      SoundEngine.playClick();
      setStatusFeedback(`Repositioned "${nextName}" cleanly on road.`);
      setMapMode('select-stop');
    }
  };

  const handleSave = (activate: boolean) => {
    if (activate && !liveValidation.valid) {
      setStatusFeedback('Resolve validation errors below before activating this route.');
      return;
    }
    const payload: RouteDef = {
      ...edited,
      id: edited.id.trim() || `Draft Route ${Date.now().toString().slice(-3)}`,
      active: activate,
      nodePath: liveValidation.forwardNodePath,
      fleetEnd: edited.directionMode === 'one-way' ? 0 : edited.fleetEnd,
    };
    const res = upsertRoute(payload, isExisting, originalRouteId);
    if (!res.ok) {
      setStatusFeedback(res.error || 'Could not save route.');
      return;
    }
    SoundEngine.playClick();
    setStatusFeedback(activate ? `Route "${payload.id}" saved & activated!` : `Draft "${payload.id}" saved.`);
    setStudioView('directory');
    setInspectedRouteId(payload.id);
    setMapMode('select-stop');
  };

  const tabs: { id: AdminTab; label: string; icon: React.ReactNode }[] = [
    { id: 'city', label: 'City Bus', icon: <Route className="w-3.5 h-3.5" /> },
    { id: 'intercity', label: 'Intercity', icon: <Route className="w-3.5 h-3.5" /> },
    { id: 'terminals', label: 'Terminals', icon: <MapPin className="w-3.5 h-3.5" /> },
    { id: 'showroom', label: 'Fleet 3D', icon: <Bus className="w-3.5 h-3.5" /> },
    { id: 'world', label: 'World', icon: <Building2 className="w-3.5 h-3.5" /> },
  ];

  const canvasEditedRoute =
    tab === 'city' || tab === 'intercity' ? (studioView === 'editor' ? edited : inspectedRoute) : undefined;

  return (
    <div className="fixed inset-0 flex flex-col bg-slate-950 text-slate-100">
      <header className="px-5 py-3 border-b border-white/10 bg-slate-900/95 backdrop-blur-md flex items-center justify-between gap-4 shrink-0">
        <div className="min-w-0">
          <h1 className="text-lg sm:text-xl font-black tracking-tight text-white flex items-center gap-2 truncate">
            <Sliders className="w-5 h-5 text-amber-400 shrink-0" />
            Command Centre · Route Studio
          </h1>
          <p className="text-xs text-slate-400 truncate">
            5.4 km World · Enlarged American Transit Hubs · Bidirectional & One-Way Route Validator
          </p>
        </div>

        <nav className="hidden xl:flex items-center gap-1.5 bg-slate-950 p-1 rounded-xl border border-white/10">
          {tabs.map((t) => (
            <button
              key={t.id}
              onClick={() => switchTab(t.id)}
              className={`inline-flex items-center gap-1.5 py-1.5 px-3 rounded-lg text-xs font-bold transition cursor-pointer ${
                tab === t.id
                  ? 'bg-amber-400 text-slate-950 shadow'
                  : 'text-slate-300 hover:bg-slate-800 hover:text-white'
              }`}
            >
              {t.icon}
              <span>{t.label}</span>
            </button>
          ))}
        </nav>

        <button
          onClick={() => {
            SoundEngine.playClick();
            setScreen('home');
          }}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-white/15 text-xs sm:text-sm font-bold text-white transition shrink-0 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Home
        </button>
      </header>

      <div className="flex-1 flex flex-col lg:flex-row min-h-0">
        <aside className="w-full lg:w-[465px] shrink-0 border-b lg:border-b-0 lg:border-r border-white/10 bg-slate-900/70 flex flex-col min-h-0">
          <div className="grid grid-cols-5 xl:hidden gap-1 p-2 border-b border-white/10 shrink-0">
            {tabs.map((t) => (
              <button
                key={t.id}
                onClick={() => switchTab(t.id)}
                className={`flex flex-col items-center justify-center gap-0.5 py-1.5 px-1 rounded-lg text-[10px] font-bold transition cursor-pointer ${
                  tab === t.id
                    ? 'bg-amber-400 text-slate-950 shadow'
                    : 'bg-slate-800/80 text-slate-300 hover:bg-slate-800'
                }`}
              >
                {t.icon}
                <span className="truncate max-w-full">{t.label}</span>
              </button>
            ))}
          </div>

          {(tab === 'city' || tab === 'intercity') && studioView === 'directory' && (
            <RouteDirectoryTab
              activeCategory={activeCategory}
              routes={directoryRoutes}
              validations={directoryValidations}
              search={dirSearch}
              onSearchChange={setDirSearch}
              statusFilter={dirStatusFilter}
              onStatusFilterChange={setDirStatusFilter}
              inspectedRouteId={inspectedRouteId}
              statusFeedback={statusFeedback}
              onNewRoute={() => startNewRoute(activeCategory)}
              onResetDefaults={() => {
                resetDefaultRoutes();
                setStatusFeedback('Reset all routes to defaults.');
              }}
              onToggleActive={toggleRouteActive}
              onAdjustFleet={adjustRouteFleet}
              onInspect={(r, x, z) => {
                setInspectedRouteId(r.id);
                if (x !== undefined && z !== undefined) panMapTo(x, z);
              }}
              onEdit={startEditRoute}
              onDuplicate={(id) => {
                SoundEngine.playClick();
                const copy = duplicateRoute(id);
                if (copy) startEditRoute(copy);
              }}
              onDelete={deleteRoute}
            />
          )}

          {(tab === 'city' || tab === 'intercity') && studioView === 'editor' && (
            <RouteEditorTab
              edited={edited}
              isExisting={isExisting}
              originalRouteId={originalRouteId}
              validation={liveValidation}
              statusFeedback={statusFeedback}
              mapMode={mapMode}
              placeTargetBayId={placeTargetBayId}
              customStopName={customStopName}
              placeSide={placeSide}
              onBackToDirectory={() => {
                setStudioView('directory');
                setMapMode('select-stop');
              }}
              onClearNew={() => startNewRoute(edited.category)}
              onChangeEdited={(fn) => setEdited((prev) => fn(prev))}
              onMoveStop={(idx, delta) => {
                const target = idx + delta;
                if (target < 0 || target >= edited.stops.length) return;
                SoundEngine.playClick();
                const next = [...edited.stops];
                const tmp = next[idx];
                next[idx] = next[target];
                next[target] = tmp;
                setEdited((prev) => withRecomputedStops(prev, next));
              }}
              onRemoveStop={(idx) => {
                SoundEngine.playClick();
                setEdited((prev) => withRecomputedStops(prev, prev.stops.filter((_, i) => i !== idx)));
              }}
              onToggleStopEnabled={(idx) => {
                SoundEngine.playClick();
                setEdited((prev) =>
                  withRecomputedStops(
                    prev,
                    prev.stops.map((s, i) => (i === idx ? { ...s, enabled: s.enabled === false } : s))
                  )
                );
              }}
              onStopHaltChange={(idx, valStr) => {
                const num = valStr.trim() === '' ? undefined : Math.max(1, Math.min(45, Number(valStr) || 1));
                setEdited((prev) => ({
                  ...prev,
                  stops: prev.stops.map((s, i) => (i === idx ? { ...s, haltSeconds: num } : s)),
                }));
              }}
              onTogglePlaceMode={() => setMapMode((m) => (m === 'select-stop' ? 'place-stop' : 'select-stop'))}
              onPlaceTargetBayChange={setPlaceTargetBayId}
              onCustomStopNameChange={setCustomStopName}
              onPlaceSideChange={setPlaceSide}
              onPanMapTo={panMapTo}
              onSave={handleSave}
            />
          )}

          {tab !== 'city' && tab !== 'intercity' && (
            <div className="flex-1 overflow-y-auto p-3.5 space-y-3.5">
              {tab === 'terminals' && (
                <TerminalsTab
                  selectedTerminalId={selectedTerminalId}
                  onSelectTerminal={(id, x, z) => {
                    setSelectedTerminalId(id);
                    panMapTo(x, z);
                  }}
                  onPanMapTo={panMapTo}
                />
              )}
              {tab === 'showroom' && <ShowroomTab />}
              {tab === 'world' && <WorldSettingsTab />}
            </div>
          )}

          {(tab === 'world' || tab === 'showroom') && (
            <div className="p-3 border-t border-white/10 bg-slate-900/95 space-y-2 shrink-0">
              <div className="text-[11px] text-slate-400">
                {cfg.isDirty ? 'Unsaved appearance/graphics changes. Press Save.' : 'All settings saved.'}
              </div>
              <div className="grid grid-cols-3 gap-2">
                <button
                  onClick={() => cfg.resetDefaults()}
                  className="py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold cursor-pointer"
                >
                  Defaults
                </button>
                <button
                  onClick={() => cfg.revertConfig()}
                  className="py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold cursor-pointer"
                >
                  Revert
                </button>
                <button
                  onClick={() => {
                    SoundEngine.playClick();
                    cfg.saveConfig();
                  }}
                  className="inline-flex items-center justify-center gap-1 py-2 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-black cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" /> Save
                </button>
              </div>
            </div>
          )}
        </aside>

        <div className="flex-1 relative min-h-[380px]">
          {tab === 'showroom' ? (
            <div className="relative w-full h-full">
              <ShowroomPreview />
              <div className="absolute top-3 right-3 flex flex-wrap gap-2 bg-slate-950/75 backdrop-blur-md border border-white/15 rounded-xl p-2">
                <button
                  onClick={() => setShowroomSpinWheels(!showroomSpinWheels)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                    showroomSpinWheels ? 'bg-amber-400 text-slate-950' : 'bg-slate-800 text-slate-200'
                  }`}
                >
                  <Disc className="w-3.5 h-3.5" /> Wheels Demo
                </button>
                <button
                  onClick={() => {
                    SoundEngine.playDoorChime();
                    setShowroomDoorsOpen(!showroomDoorsOpen);
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                    showroomDoorsOpen ? 'bg-sky-400 text-slate-950' : 'bg-slate-800 text-slate-200'
                  }`}
                >
                  <DoorOpen className="w-3.5 h-3.5" /> Doors & Kneel
                </button>
                <button
                  onClick={() => setShowroomLightsOn(!showroomLightsOn)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                    showroomLightsOn ? 'bg-emerald-400 text-slate-950' : 'bg-slate-800 text-slate-200'
                  }`}
                >
                  <Lightbulb className="w-3.5 h-3.5" /> Light Test
                </button>
              </div>
              <div className="absolute bottom-3 left-3 bg-slate-950/75 text-slate-200 text-xs px-3 py-1.5 rounded-full border border-white/10 backdrop-blur-md flex items-center gap-1.5 pointer-events-none">
                <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                Drag to orbit 3D PBR Fleet Showroom · Scroll to zoom
              </div>
            </div>
          ) : (
            <TacticalMapCanvas
              editedRoute={canvasEditedRoute}
              forwardPathOverride={
                studioView === 'editor'
                  ? liveValidation.forwardNodePath
                  : inspectedValidation?.forwardNodePath
              }
              reversePathOverride={
                studioView === 'editor'
                  ? liveValidation.reverseNodePath
                  : inspectedValidation?.reverseNodePath
              }
              onSelectStop={
                (tab === 'city' || tab === 'intercity') && studioView === 'editor'
                  ? handleSelectStopOnMap
                  : undefined
              }
              mapMode={studioView === 'editor' ? mapMode : 'select-stop'}
              placePreferredSide={placeSide}
              onPlaceRoadStop={handlePlaceRoadStop}
              focusTarget={focusTarget}
              highlightedTerminalId={tab === 'terminals' ? selectedTerminalId : null}
              activeCategory={tab === 'city' ? 'city' : tab === 'intercity' ? 'intercity' : undefined}
            />
          )}
        </div>
      </div>
    </div>
  );
};
