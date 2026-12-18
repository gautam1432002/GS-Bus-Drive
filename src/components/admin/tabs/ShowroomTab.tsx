import React from 'react';
import { BUS_ARCHETYPES, PAINT_SCHEMES } from '../../../store/constants';
import { useConfigStore } from '../../../store/useConfigStore';
import { RimFinish } from '../../../types/game';

export const ShowroomTab: React.FC = () => {
  const cfg = useConfigStore();
  const rimOptions: { id: RimFinish; label: string }[] = [
    { id: 'silver', label: 'Silver Alloy' },
    { id: 'gunmetal', label: 'Gunmetal' },
    { id: 'chrome', label: 'Chrome' },
    { id: 'gold', label: 'Gold Sport' },
  ];

  return (
    <>
      <div className="bg-slate-950/70 border border-white/10 rounded-xl p-3 space-y-2">
        <div className="text-[11px] font-extrabold tracking-wider text-slate-400 uppercase">
          City & Intercity Fleet Models
        </div>
        <div className="grid grid-cols-1 gap-1.5">
          {BUS_ARCHETYPES.map((arch, i) => (
            <button
              key={arch.id}
              onClick={() => cfg.updateConfig({ busModel: i })}
              className={`py-2 px-3 rounded-lg text-xs font-bold border flex items-center justify-between gap-2 cursor-pointer ${
                cfg.busModel === i
                  ? 'bg-amber-400 text-slate-950 border-amber-300'
                  : 'bg-slate-900 text-slate-200 border-white/10'
              }`}
            >
              <span className="truncate">{arch.name}</span>
              <span className="uppercase text-[10px] opacity-80 shrink-0">{arch.category}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="bg-slate-950/70 border border-white/10 rounded-xl p-3 space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-extrabold tracking-wider text-slate-400 uppercase">
            3-Tone Paint & Livery
          </span>
          <label className="text-xs text-slate-300 flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={cfg.customColors}
              onChange={(e) => cfg.updateConfig({ customColors: e.target.checked })}
              className="accent-amber-400"
            />
            Custom
          </label>
        </div>
        <div className="flex flex-wrap gap-2">
          {PAINT_SCHEMES.map((s, i) => (
            <button
              key={s.name}
              title={s.name}
              onClick={() => cfg.updateConfig({ paintScheme: i, customColors: false })}
              style={{
                background: `linear-gradient(135deg, ${s.body} 50%, ${s.roof} 50% 78%, ${s.stripe} 78%)`,
              }}
              className={`w-9 h-7 rounded-md border-2 cursor-pointer ${
                !cfg.customColors && cfg.paintScheme === i
                  ? 'border-white ring-2 ring-amber-400'
                  : 'border-slate-700'
              }`}
            />
          ))}
        </div>
        <div className="grid grid-cols-3 gap-2 pt-1">
          <label className="text-xs text-slate-400">
            Body
            <input
              type="color"
              value={cfg.colorBody}
              onChange={(e) => cfg.updateConfig({ colorBody: e.target.value, customColors: true })}
              className="mt-1 w-full h-8 rounded bg-slate-900 border border-white/15 cursor-pointer"
            />
          </label>
          <label className="text-xs text-slate-400">
            Roof
            <input
              type="color"
              value={cfg.colorRoof}
              onChange={(e) => cfg.updateConfig({ colorRoof: e.target.value, customColors: true })}
              className="mt-1 w-full h-8 rounded bg-slate-900 border border-white/15 cursor-pointer"
            />
          </label>
          <label className="text-xs text-slate-400">
            Stripe
            <input
              type="color"
              value={cfg.colorStripe}
              onChange={(e) => cfg.updateConfig({ colorStripe: e.target.value, customColors: true })}
              className="mt-1 w-full h-8 rounded bg-slate-900 border border-white/15 cursor-pointer"
            />
          </label>
        </div>
      </div>

      <div className="bg-slate-950/70 border border-white/10 rounded-xl p-3 space-y-2">
        <div className="text-[11px] font-extrabold tracking-wider text-slate-400 uppercase">
          Alloy Rim Finish
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          {rimOptions.map((r) => (
            <button
              key={r.id}
              onClick={() => cfg.updateConfig({ rimFinish: r.id })}
              className={`py-1.5 px-2 rounded-lg text-xs font-semibold border cursor-pointer ${
                cfg.rimFinish === r.id
                  ? 'bg-amber-400 text-slate-950 border-amber-300'
                  : 'bg-slate-900 text-slate-300 border-white/10'
              }`}
            >
              {r.label}
            </button>
          ))}
        </div>
      </div>
    </>
  );
};
