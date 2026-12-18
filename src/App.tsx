import React, { useEffect, useRef } from 'react';
import { useConfigStore } from './store/useConfigStore';
import { useGameStore } from './store/useGameStore';
import { SoundEngine } from './engine/audio/SoundEngine';
import { HomeScreen } from './components/home/HomeScreen';
import { CommandCentre } from './components/admin/CommandCentre';
import { CityScene } from './components/canvas/CityScene';
import { GameHud } from './components/hud/GameHud';

export const App: React.FC = () => {
  const screen = useGameStore((s) => s.screen);
  const keysRef = useRef<Record<string, boolean>>({});

  const audioEnabled = useConfigStore((s) => s.audioEnabled);
  const masterVolume = useConfigStore((s) => s.masterVolume);

  useEffect(() => {
    SoundEngine.setSettings(audioEnabled, masterVolume);
  }, [audioEnabled, masterVolume]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      keysRef.current[k] = true;

      const state = useGameStore.getState();
      if (state.screen !== 'game') return;

      if (e.key.startsWith('Arrow') || e.key === ' ') {
        e.preventDefault();
      }
      if (k === 'e' && !e.shiftKey) state.cycleTimeOfDay();
      else if (k === 'c') state.cycleCameraMode();
      else if (k >= '1' && k <= '6') state.setCameraMode(Number(k) - 1);
      else if (k === 'v') {
        state.toggleWipers();
        SoundEngine.playClick();
        state.pushToast(useGameStore.getState().wipersOn ? 'Wipers ON' : 'Wipers OFF', '#4ade80');
      } else if (k === 'n') state.cycleFollowedBus(1);
      else if (k === 'b') state.cycleFollowedBus(-1);
      else if (k === 'p') state.togglePause();
      else if (k === 'x') {
        SoundEngine.playHorn();
        state.pushToast('HONK!', '#fde047');
      } else if (k === 'escape') {
        SoundEngine.stopEngine();
        state.exitToHome();
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current[e.key.toLowerCase()] = false;
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, []);

  if (screen === 'home') {
    return <HomeScreen />;
  }

  if (screen === 'admin') {
    return <CommandCentre />;
  }

  return (
    <div className="fixed inset-0 bg-slate-950 overflow-hidden">
      <CityScene keysRef={keysRef} />
      <GameHud keysRef={keysRef} />
    </div>
  );
};

export default App;
