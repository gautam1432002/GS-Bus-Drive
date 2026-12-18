import React, { useMemo, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { SoundEngine } from '../../../engine/audio/SoundEngine';
import { BUS_BAYS } from '../../../engine/world/BusBayBuilder';
import { TERMINALS } from '../../../engine/world/TerminalBuilder';
import { useGameStore } from '../../../store/useGameStore';
import { useMapStore } from '../../../store/useMapStore';

interface TerminalsTabProps {
  selectedTerminalId: string;
  onSelectTerminal: (id: string, x: number, z: number) => void;
  onPanMapTo: (x: number, z: number) => void;
}

export const TerminalsTab: React.FC<TerminalsTabProps> = ({
  selectedTerminalId,
  onSelectTerminal,
  onPanMapTo,
}) => {
  const routes = useGameStore((s) => s.routes);
  const mapVersion = useMapStore((s) => s.mapVersion);
  const deleteCustomBusStop = useMapStore((s) => s.deleteCustomBusStop);
  const [stopQuery, setStopQuery] = useState('');

  const activeTerminal = TERMINALS.find((t) => t.id === selectedTerminalId) || TERMINALS[0];

  const filteredBays = useMemo(() => {
    const q = stopQuery.trim().toLowerCase();
    return BUS_BAYS.filter(
      (b) => !q || b.name.toLowerCase().includes(q) || b.district.toLowerCase().includes(q)
    );
  }, [stopQuery, mapVersion]);

  const terminalConnectedRoutes = useMemo(() => {
    return routes.filter(
      (r) =>
        r.fromTerminalId === activeTerminal.id ||
        r.toTerminalId === activeTerminal.id ||
        r.stops.some((s) => s.kind === 'terminal' && s.id === activeTerminal.id)
    );
  }, [routes, activeTerminal.id]);

  return (
    <>
      <div className="bg-slate-950/70 border border-white/10 rounded-xl p-3 space-y-2.5">
        <div className="text-[11px] font-extrabold tracking-wider text-amber-300 uppercase">
          4 Enlarged American Transit Hubs
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          {TERMINALS.map((t) => (
            <button
              key={t.id}
              onClick={() => {
                SoundEngine.playClick();
                onSelectTerminal(t.id, t.x, t.z);
              }}
              className={`py-2 px-2.5 rounded-lg text-xs font-bold border text-left truncate cursor-pointer ${
                selectedTerminalId === t.id
                  ? 'bg-amber-400 text-slate-950 border-amber-300'
                  : 'bg-slate-900 text-slate-200 border-white/10 hover:border-white/25'
              }`}
            >
              {t.name}
            </button>
          ))}
        </div>

        <div className="bg-slate-900/90 border border-white/10 rounded-lg p-3 space-y-2 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="font-bold text-white truncate">{activeTerminal.name}</span>
            <span className="text-[10px] uppercase px-2 py-0.5 rounded bg-slate-800 text-amber-300 shrink-0">
              {activeTerminal.district}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2 text-[11px]">
            <div className="bg-sky-500/10 border border-sky-400/25 rounded-lg px-2.5 py-1.5">
              City Wing: <b className="text-sky-300">C1–C{activeTerminal.cityBays}</b>
            </div>
            <div className="bg-purple-500/10 border border-purple-400/25 rounded-lg px-2.5 py-1.5">
              Intercity: <b className="text-purple-300">I1–I{activeTerminal.intercityBays}</b>
            </div>
          </div>
          <div>
            <div className="text-[10px] font-bold uppercase text-slate-400 mb-1">
              Connected Lines ({terminalConnectedRoutes.length})
            </div>
            <div className="flex flex-wrap gap-1">
              {terminalConnectedRoutes.map((r) => (
                <span
                  key={r.id}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-950 border border-white/15 text-slate-200"
                >
                  <span className="w-2 h-2 rounded-full" style={{ backgroundColor: r.color }} />
                  {r.id}
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="bg-slate-950/70 border border-white/10 rounded-xl p-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-extrabold tracking-wider text-slate-400 uppercase">
            Roadside Bus Bays ({filteredBays.length})
          </span>
          <input
            value={stopQuery}
            onChange={(e) => setStopQuery(e.target.value)}
            placeholder="Filter bay or district…"
            className="px-2 py-1 rounded-lg bg-slate-900 border border-white/15 text-[11px] text-white w-36"
          />
        </div>
        <div className="max-h-[300px] overflow-y-auto space-y-1.5 pr-1">
          {filteredBays.map((b) => (
            <div
              key={b.id}
              className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-slate-900/80 border border-white/5 text-[11px]"
            >
              <button
                onClick={() => onPanMapTo(b.dockPose.x, b.dockPose.z)}
                className="min-w-0 text-left flex-1 cursor-pointer"
              >
                <div className="font-semibold text-white truncate">
                  {b.name} {b.isCustom && <span className="text-emerald-400">(Custom)</span>}
                </div>
                <div className="text-[10px] text-slate-400 capitalize">{b.district}</div>
              </button>
              <span
                className={`px-2 py-0.5 rounded-full text-[9px] font-extrabold uppercase shrink-0 ${
                  b.categoryHint === 'intercity'
                    ? 'bg-purple-500/20 text-purple-300'
                    : 'bg-sky-500/20 text-sky-300'
                }`}
              >
                {b.categoryHint}
              </span>
              {b.isCustom && (
                <button
                  onClick={() => deleteCustomBusStop(b.id)}
                  className="p-1 rounded hover:bg-rose-500/20 text-rose-300 cursor-pointer"
                  title="Remove Custom / Revert Repositioned Bay"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              )}
            </div>
          ))}
        </div>
      </div>
    </>
  );
};
