import React from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Check,
  CheckCircle2,
  Compass,
  Crosshair,
  Eye,
  EyeOff,
  MapPin,
  Save,
  Trash2,
  XCircle,
} from 'lucide-react';
import { BUS_ARCHETYPES, PAINT_SCHEMES } from '../../../store/constants';
import { RouteValidationResult, getStopCoordinates } from '../../../engine/sim/RouteValidator';
import { BUS_BAYS } from '../../../engine/world/BusBayBuilder';
import {
  RouteDef,
  RouteDirectionMode,
  RouteTurnaroundMode,
} from '../../../types/game';

interface RouteEditorTabProps {
  edited: RouteDef;
  isExisting: boolean;
  originalRouteId?: string;
  validation: RouteValidationResult;
  statusFeedback: string;
  mapMode: 'select-stop' | 'place-stop';
  placeTargetBayId: string;
  customStopName: string;
  placeSide: 1 | -1 | 'auto';
  onBackToDirectory: () => void;
  onClearNew: () => void;
  onChangeEdited: (updater: (prev: RouteDef) => RouteDef) => void;
  onMoveStop: (idx: number, delta: -1 | 1) => void;
  onRemoveStop: (idx: number) => void;
  onToggleStopEnabled: (idx: number) => void;
  onStopHaltChange: (idx: number, val: string) => void;
  onTogglePlaceMode: () => void;
  onPlaceTargetBayChange: (id: string) => void;
  onCustomStopNameChange: (name: string) => void;
  onPlaceSideChange: (side: 1 | -1 | 'auto') => void;
  onPanMapTo: (x: number, z: number) => void;
  onSave: (activate: boolean) => void;
}

export const RouteEditorTab: React.FC<RouteEditorTabProps> = ({
  edited,
  isExisting,
  originalRouteId,
  validation,
  statusFeedback,
  mapMode,
  placeTargetBayId,
  customStopName,
  placeSide,
  onBackToDirectory,
  onClearNew,
  onChangeEdited,
  onMoveStop,
  onRemoveStop,
  onToggleStopEnabled,
  onStopHaltChange,
  onTogglePlaceMode,
  onPlaceTargetBayChange,
  onCustomStopNameChange,
  onPlaceSideChange,
  onPanMapTo,
  onSave,
}) => {
  const matchingArchetypes = BUS_ARCHETYPES.filter((a) => a.category === edited.category);

  return (
    <div className="flex-1 flex flex-col min-h-0">
      <div className="px-3.5 py-2.5 border-b border-white/10 flex items-center justify-between gap-2 bg-slate-950/60 shrink-0">
        <button
          onClick={onBackToDirectory}
          className="inline-flex items-center gap-1 text-xs font-bold text-slate-300 hover:text-white cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" /> Directory
        </button>
        <span className="text-xs font-extrabold uppercase tracking-wider text-amber-300 truncate">
          {isExisting ? `Editing · ${originalRouteId}` : 'New Route Builder'}
        </span>
        <button
          onClick={onClearNew}
          className="text-[11px] text-slate-400 hover:text-white underline cursor-pointer"
        >
          Clear
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-3.5 space-y-3">
        {/* Identity & Direction */}
        <div className="bg-slate-950/75 border border-white/10 rounded-xl p-3 space-y-2.5">
          <div className="grid grid-cols-12 gap-2">
            <label className="col-span-3 text-[11px] text-slate-400">
              No.
              <input
                value={edited.routeNumber || ''}
                onChange={(e) => onChangeEdited((p) => ({ ...p, routeNumber: e.target.value }))}
                placeholder="C6"
                className="mt-1 w-full px-2 py-1.5 rounded-lg bg-slate-900 border border-white/15 text-xs text-white font-bold"
              />
            </label>
            <label className="col-span-6 text-[11px] text-slate-400">
              Route ID / Name
              <input
                value={edited.id}
                onChange={(e) => onChangeEdited((p) => ({ ...p, id: e.target.value }))}
                placeholder="C6 Airport Express"
                className="mt-1 w-full px-2 py-1.5 rounded-lg bg-slate-900 border border-white/15 text-xs text-white"
              />
            </label>
            <label className="col-span-3 text-[11px] text-slate-400">
              Color
              <input
                type="color"
                value={edited.color}
                onChange={(e) => onChangeEdited((p) => ({ ...p, color: e.target.value }))}
                className="mt-1 w-full h-8 rounded-lg bg-slate-900 border border-white/15 cursor-pointer"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div className="text-[11px] text-slate-400">
              Service Class
              <div className="grid grid-cols-2 gap-1 mt-1">
                {(['city', 'intercity'] as const).map((cat) => (
                  <button
                    key={cat}
                    onClick={() =>
                      onChangeEdited((p) => ({
                        ...p,
                        category: cat,
                        busModel: cat === 'city' ? 0 : 2,
                      }))
                    }
                    className={`py-1 rounded-lg text-[11px] font-bold uppercase cursor-pointer ${
                      edited.category === cat
                        ? 'bg-amber-400 text-slate-950'
                        : 'bg-slate-900 text-slate-300 border border-white/10'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </div>

            <div className="text-[11px] text-slate-400">
              Direction Mode
              <div className="grid grid-cols-2 gap-1 mt-1">
                {(['bidirectional', 'one-way'] as const).map((dm) => (
                  <button
                    key={dm}
                    onClick={() =>
                      onChangeEdited((p) => ({
                        ...p,
                        directionMode: dm as RouteDirectionMode,
                        fleetEnd: dm === 'one-way' ? 0 : Math.max(1, p.fleetEnd),
                      }))
                    }
                    className={`py-1 rounded-lg text-[10px] font-bold uppercase cursor-pointer ${
                      (edited.directionMode || 'bidirectional') === dm
                        ? 'bg-sky-400 text-slate-950'
                        : 'bg-slate-900 text-slate-300 border border-white/10'
                    }`}
                  >
                    {dm === 'bidirectional' ? 'Bi-Dir' : 'One-Way'}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <label className="text-[11px] text-slate-400">
              Turnaround Behavior
              <select
                value={edited.turnaroundMode || 'terminal'}
                onChange={(e) =>
                  onChangeEdited((p) => ({
                    ...p,
                    turnaroundMode: e.target.value as RouteTurnaroundMode,
                  }))
                }
                className="mt-1 w-full px-2 py-1.5 rounded-lg bg-slate-900 border border-white/15 text-xs text-white"
              >
                <option value="terminal">Terminal Bay Turnaround</option>
                <option value="reverse-at-end">Reverse Return Leg</option>
                <option value="loop-respawn">One-Way Loop Respawn</option>
              </select>
            </label>
            <label className="text-[11px] text-slate-400">
              Turnaround Wait (s)
              <input
                type="number"
                min={2}
                max={45}
                value={edited.turnaroundWait}
                onChange={(e) =>
                  onChangeEdited((p) => ({
                    ...p,
                    turnaroundWait: Math.max(2, Number(e.target.value) || 8),
                  }))
                }
                className="mt-1 w-full px-2 py-1.5 rounded-lg bg-slate-900 border border-white/15 text-xs text-white"
              />
            </label>
          </div>
        </div>

        {/* Road Stop Placement Tool */}
        <div className="bg-slate-950/75 border border-white/10 rounded-xl p-3 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-extrabold uppercase tracking-wider text-emerald-300">
              Map Tool · Stops & Curbs
            </span>
            <button
              onClick={onTogglePlaceMode}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                mapMode === 'place-stop'
                  ? 'bg-emerald-400 text-slate-950'
                  : 'bg-slate-800 hover:bg-slate-700 text-slate-200'
              }`}
            >
              <MapPin className="w-3 h-3" />
              {mapMode === 'place-stop' ? 'Cancel Place Mode' : 'Place / Move Road Stop'}
            </button>
          </div>

          {mapMode === 'place-stop' ? (
            <div className="space-y-2 pt-1 border-t border-white/10">
              <select
                value={placeTargetBayId}
                onChange={(e) => onPlaceTargetBayChange(e.target.value)}
                className="w-full px-2 py-1.5 rounded-lg bg-slate-900 border border-white/15 text-xs text-white"
              >
                <option value="__new__">+ Place New Custom Stop on Road</option>
                {BUS_BAYS.map((b) => (
                  <option key={b.id} value={b.id}>
                    Reposition: {b.name}
                  </option>
                ))}
              </select>
              <div className="grid grid-cols-12 gap-1.5">
                {placeTargetBayId === '__new__' && (
                  <input
                    value={customStopName}
                    onChange={(e) => onCustomStopNameChange(e.target.value)}
                    placeholder="New Stop Name…"
                    className="col-span-7 px-2 py-1 rounded-lg bg-slate-900 border border-white/15 text-xs text-white"
                  />
                )}
                <select
                  value={String(placeSide)}
                  onChange={(e) =>
                    onPlaceSideChange(
                      e.target.value === 'auto' ? 'auto' : (Number(e.target.value) as 1 | -1)
                    )
                  }
                  className={`${
                    placeTargetBayId === '__new__' ? 'col-span-5' : 'col-span-12'
                  } px-2 py-1 rounded-lg bg-slate-900 border border-white/15 text-xs text-white`}
                >
                  <option value="auto">Curb: Auto Side</option>
                  <option value="1">Fwd Right Curb</option>
                  <option value="-1">Rev Right Curb</option>
                </select>
              </div>
              <p className="text-[10px] text-emerald-200/80">
                Click any ground road segment (&ge; 35 m from intersections) on the right map.
              </p>
            </div>
          ) : (
            <p className="text-[10px] text-slate-400">
              Click any Terminal or Bus Bay dot on the map to append stops in order.
            </p>
          )}
        </div>

        {/* Ordered Stop List */}
        <div className="bg-slate-950/75 border border-white/10 rounded-xl p-3 space-y-2">
          <div className="flex items-center justify-between text-[11px] font-extrabold uppercase tracking-wider text-slate-400">
            <span>Ordered Stops ({edited.stops.length})</span>
            <span className="text-sky-300 font-mono">
              {validation.distanceKm.toFixed(2)} km · ~{validation.estimatedMinutes}m
            </span>
          </div>

          <div className="space-y-1.5 max-h-[210px] overflow-y-auto pr-0.5">
            {edited.stops.map((st, idx) => {
              const dis = st.enabled === false;
              return (
                <div
                  key={`${st.id}_${idx}`}
                  className={`flex items-center gap-1.5 px-2 py-1.5 rounded-lg bg-slate-900/90 border border-white/10 text-[11px] ${
                    dis ? 'opacity-50' : ''
                  }`}
                >
                  <span
                    className="w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-black text-white shrink-0"
                    style={{ backgroundColor: edited.color }}
                  >
                    {idx + 1}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold text-white truncate">{st.name}</div>
                    <div className="text-[9px] text-slate-400 uppercase">
                      {idx === 0
                        ? 'Start'
                        : idx === edited.stops.length - 1
                        ? 'End'
                        : st.kind === 'terminal'
                        ? 'Hub Transfer'
                        : 'Roadside Bay'}
                    </div>
                  </div>

                  <input
                    type="number"
                    min={1}
                    max={45}
                    value={st.haltSeconds ?? ''}
                    placeholder={`${edited.haltDuration}s`}
                    onChange={(e) => onStopHaltChange(idx, e.target.value)}
                    title="Per-stop halt override (seconds)"
                    className="w-11 px-1 py-0.5 rounded bg-slate-950 border border-white/15 text-[10px] text-center text-amber-200"
                  />

                  <button
                    onClick={() => onToggleStopEnabled(idx)}
                    className="p-1 rounded hover:bg-white/10 text-slate-300 cursor-pointer"
                    title={dis ? 'Enable stop' : 'Disable stop'}
                  >
                    {dis ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                  </button>
                  <button
                    onClick={() => onMoveStop(idx, -1)}
                    disabled={idx === 0}
                    className="p-1 rounded hover:bg-white/10 disabled:opacity-30 text-slate-300 cursor-pointer"
                    title="Move Up"
                  >
                    <ArrowUp className="w-3 h-3" />
                  </button>
                  <button
                    onClick={() => onMoveStop(idx, 1)}
                    disabled={idx === edited.stops.length - 1}
                    className="p-1 rounded hover:bg-white/10 disabled:opacity-30 text-slate-300 cursor-pointer"
                    title="Move Down"
                  >
                    <ArrowDown className="w-3 h-3" />
                  </button>
                  <button
                    onClick={() => onRemoveStop(idx)}
                    className="p-1 rounded hover:bg-rose-500/20 text-rose-300 cursor-pointer"
                    title="Remove Stop"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              );
            })}
            {edited.stops.length === 0 && (
              <div className="text-[11px] text-slate-500 py-3 text-center">
                No stops added yet. Click terminals or bus bays on the map.
              </div>
            )}
          </div>
        </div>

        {/* Fleet Assignment & Schedule */}
        <div className="bg-slate-950/75 border border-white/10 rounded-xl p-3 space-y-2.5">
          <div className="text-[11px] font-extrabold uppercase tracking-wider text-slate-400">
            Fleet Assignment & Schedule
          </div>
          <div className="grid grid-cols-2 gap-2">
            <label className="text-[11px] text-slate-400">
              Bus Model
              <select
                value={edited.busModel}
                onChange={(e) => onChangeEdited((p) => ({ ...p, busModel: Number(e.target.value) }))}
                className="mt-1 w-full px-2 py-1.5 rounded-lg bg-slate-900 border border-white/15 text-xs text-white"
              >
                {matchingArchetypes.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-[11px] text-slate-400">
              Livery Preset
              <select
                value={
                  edited.livery
                    ? PAINT_SCHEMES.findIndex(
                        (p) =>
                          p.body === edited.livery?.[0] &&
                          p.roof === edited.livery?.[1] &&
                          p.stripe === edited.livery?.[2]
                      )
                    : -1
                }
                onChange={(e) => {
                  const idx = Number(e.target.value);
                  if (idx < 0) onChangeEdited((p) => ({ ...p, livery: undefined }));
                  else {
                    const ps = PAINT_SCHEMES[idx];
                    onChangeEdited((p) => ({ ...p, livery: [ps.body, ps.roof, ps.stripe] }));
                  }
                }}
                className="mt-1 w-full px-2 py-1.5 rounded-lg bg-slate-900 border border-white/15 text-xs text-white"
              >
                <option value={-1}>Route Accent Livery</option>
                {PAINT_SCHEMES.map((ps, idx) => (
                  <option key={ps.name} value={idx}>
                    {ps.name}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="grid grid-cols-4 gap-1.5">
            <label className="text-[11px] text-slate-400">
              Start Fleet
              <input
                type="number"
                min={0}
                max={6}
                value={edited.fleetStart}
                onChange={(e) =>
                  onChangeEdited((p) => ({
                    ...p,
                    fleetStart: Math.min(6, Math.max(0, Number(e.target.value) || 0)),
                  }))
                }
                className="mt-1 w-full px-2 py-1 rounded-lg bg-slate-900 border border-white/15 text-xs text-white"
              />
            </label>
            <label className="text-[11px] text-slate-400">
              End Fleet
              <input
                type="number"
                min={0}
                max={6}
                disabled={edited.directionMode === 'one-way'}
                value={edited.directionMode === 'one-way' ? 0 : edited.fleetEnd}
                onChange={(e) =>
                  onChangeEdited((p) => ({
                    ...p,
                    fleetEnd: Math.min(6, Math.max(0, Number(e.target.value) || 0)),
                  }))
                }
                className="mt-1 w-full px-2 py-1 rounded-lg bg-slate-900 border border-white/15 text-xs text-white disabled:opacity-40"
              />
            </label>
            <label className="text-[11px] text-slate-400">
              Freq (s)
              <input
                type="number"
                min={4}
                max={120}
                value={edited.dispatchFreq}
                onChange={(e) =>
                  onChangeEdited((p) => ({
                    ...p,
                    dispatchFreq: Math.min(120, Math.max(4, Number(e.target.value) || 14)),
                  }))
                }
                className="mt-1 w-full px-2 py-1 rounded-lg bg-slate-900 border border-white/15 text-xs text-white"
              />
            </label>
            <label className="text-[11px] text-slate-400">
              Speed (m/s)
              <input
                type="number"
                min={6}
                max={28}
                value={edited.speed}
                onChange={(e) =>
                  onChangeEdited((p) => ({
                    ...p,
                    speed: Math.min(28, Math.max(6, Number(e.target.value) || 15)),
                  }))
                }
                className="mt-1 w-full px-2 py-1 rounded-lg bg-slate-900 border border-white/15 text-xs text-white"
              />
            </label>
          </div>
        </div>
      </div>

      {/* Real-Time Validation Footer Bar */}
      <div className="p-3 border-t border-white/10 bg-slate-950/95 space-y-2 shrink-0">
        <div
          className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-[11px] font-bold border ${
            validation.valid
              ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-300'
              : 'bg-rose-500/15 border-rose-400/40 text-rose-200'
          }`}
        >
          <span className="inline-flex items-center gap-1.5">
            {validation.valid ? (
              <CheckCircle2 className="w-3.5 h-3.5" />
            ) : (
              <XCircle className="w-3.5 h-3.5" />
            )}
            {validation.valid
              ? 'Valid — Ready to Activate'
              : `${validation.issues.filter((i) => i.severity === 'error').length} Blocking Issue(s)`}
          </span>
          <span className="font-mono text-[10px]">{validation.distanceKm.toFixed(2)} km</span>
        </div>

        {validation.issues.length > 0 && (
          <div className="max-h-24 overflow-y-auto space-y-1">
            {validation.issues.map((iss) => (
              <button
                key={iss.id}
                onClick={() => iss.focusPoint && onPanMapTo(iss.focusPoint.x, iss.focusPoint.z)}
                className={`w-full text-left px-2 py-1 rounded-lg text-[10px] flex items-start gap-1.5 border cursor-pointer ${
                  iss.severity === 'error'
                    ? 'bg-rose-950/50 border-rose-500/30 text-rose-200 hover:bg-rose-950/80'
                    : 'bg-amber-950/40 border-amber-500/25 text-amber-200 hover:bg-amber-950/70'
                }`}
              >
                {iss.focusPoint ? (
                  <Crosshair className="w-3 h-3 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-3 h-3 shrink-0 mt-0.5" />
                )}
                <div className="min-w-0">
                  <div className="font-bold truncate">{iss.title}</div>
                  <div className="opacity-85 truncate">{iss.detail}</div>
                </div>
              </button>
            ))}
          </div>
        )}

        {statusFeedback && <div className="text-[11px] text-amber-200 px-1">{statusFeedback}</div>}

        <div className="grid grid-cols-3 gap-1.5">
          <button
            onClick={() => {
              const pt = edited.stops[0] && getStopCoordinates(edited.stops[0]);
              if (pt) onPanMapTo(pt.x, pt.z);
            }}
            className="inline-flex items-center justify-center gap-1 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold cursor-pointer"
          >
            <Compass className="w-3.5 h-3.5" /> Preview
          </button>
          <button
            onClick={() => onSave(false)}
            className="inline-flex items-center justify-center gap-1 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" /> Draft
          </button>
          <button
            onClick={() => onSave(true)}
            disabled={!validation.valid}
            className="inline-flex items-center justify-center gap-1 py-2 rounded-lg bg-amber-400 hover:bg-amber-300 disabled:bg-slate-700 disabled:text-slate-400 text-slate-950 text-xs font-black cursor-pointer disabled:cursor-not-allowed"
          >
            <Check className="w-3.5 h-3.5" /> Activate
          </button>
        </div>
      </div>
    </div>
  );
};
