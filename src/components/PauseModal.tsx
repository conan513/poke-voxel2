import React from 'react';
import type { AntiAliasingMode } from '../three/voxelWorldEngine';

interface PauseModalProps {
  antiAliasingMode: AntiAliasingMode;
  supportsPostProcessing: boolean;
  onResume: () => void;
  onSetAntiAliasingMode: (mode: AntiAliasingMode) => void;
  onTeleportSpawn: () => void;
  onReturnTitle: () => void;
}

export const PauseModal: React.FC<PauseModalProps> = ({
  antiAliasingMode,
  supportsPostProcessing,
  onResume,
  onSetAntiAliasingMode,
  onTeleportSpawn,
  onReturnTitle,
}) => {
  return (
    <div className="fixed inset-0 z-30 bg-slate-950/75 flex items-center justify-center p-4">
      <div className="w-full max-w-sm hud-panel rounded-2xl p-6 space-y-4">
        <div>
          <h2 className="font-display font-bold text-2xl text-white">Szünet</h2>
          <p className="text-xs text-slate-400 mt-1">
            A kalandod automatikusan mentésre kerül.
          </p>
        </div>

        <div className="hud-subcard rounded-xl p-3 text-xs text-slate-300 space-y-1">
          <div>WASD / Nyilak: Mozgás · Shift: Futás · Szóköz: Ugrás</div>
          <div>E: Harc / Gyógyító Oltár / PvP Kihívás</div>
          <div>Q: Pokélabda dobás · Bal klikk / F: Blokk törés</div>
          <div>Jobb klikk / B: Blokk lerakása · V: Kamera nézet</div>
        </div>

        <div className="hud-subcard rounded-xl p-3 space-y-2">
          <div className="text-xs font-semibold text-slate-200">Élsimítás</div>
          <div className="grid grid-cols-2 gap-2">
            {(['fxaa', 'taa'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                aria-pressed={antiAliasingMode === mode}
                disabled={!supportsPostProcessing}
                onClick={() => onSetAntiAliasingMode(mode)}
                className={`rounded-lg border px-3 py-2 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                  antiAliasingMode === mode
                    ? 'border-amber-400 bg-amber-400 text-slate-950'
                    : 'border-white/10 bg-slate-950/60 text-slate-200 hover:border-white/25'
                }`}
              >
                {mode.toUpperCase()}
                {mode === 'taa' && <span className="block text-[10px] font-normal">motion-aware</span>}
              </button>
            ))}
          </div>
          <p className="text-[10px] leading-relaxed text-slate-400">
            {supportsPostProcessing
              ? 'Az FXAA gyorsabb, a TAA simább képet adhat, de nagyobb GPU-terheléssel jár.'
              : 'A szoftveres grafikus módban az utófeldolgozás ki van kapcsolva.'}
          </p>
        </div>

        <div className="flex flex-col gap-2">
          <button
            type="button"
            onClick={onResume}
            className="w-full py-2.5 rounded-xl bg-gradient-to-b from-amber-300 to-amber-400 hover:from-amber-200 hover:to-amber-300 text-slate-950 font-display font-extrabold text-sm cursor-pointer"
          >
            Folytatás
          </button>
          <button
            type="button"
            onClick={onTeleportSpawn}
            className="w-full py-2.5 rounded-xl hud-subcard hover:border-white/25 text-white text-sm font-medium cursor-pointer"
          >
            Visszatérés a Kezdőrétre (Oltár)
          </button>
          <button
            type="button"
            onClick={onReturnTitle}
            className="w-full py-2.5 rounded-xl bg-slate-950/90 hover:bg-slate-800 border border-white/10 text-slate-300 text-sm cursor-pointer"
          >
            Főmenü
          </button>
        </div>
      </div>
    </div>
  );
};
