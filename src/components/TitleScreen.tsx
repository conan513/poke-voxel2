import React from 'react';
import { SPECIES_MAP } from '../data/speciesRegistry';
import { TYPE_COLORS } from '../game/moves';
import type { PokemonType } from '../game/types';
import { getBallItemIconUrl } from '../three/cobblemonAssets';

export type StarterSlug = 'bulbasaur' | 'charmander' | 'squirtle';

interface TitleScreenProps {
  trainerName: string;
  onTrainerNameChange: (name: string) => void;
  selectedStarter: StarterSlug;
  onSelectStarter: (slug: StarterSlug) => void;
  hasSavedProgress: boolean;
  onStart: (forceNew?: boolean) => void;
}

const STARTERS: Array<{ slug: StarterSlug; descHu: string; accent: string }> = [
  { slug: 'bulbasaur', descHu: 'Fű · Méreg — Magas védekezés és gyógyító indák', accent: '#4ade80' },
  { slug: 'charmander', descHu: 'Tűz — Gyors és erős parázs támadások', accent: '#fb923c' },
  { slug: 'squirtle', descHu: 'Víz — Kiegyensúlyozott vízsugár és páncél', accent: '#60a5fa' },
];

export const TitleScreen: React.FC<TitleScreenProps> = ({
  trainerName,
  onTrainerNameChange,
  selectedStarter,
  onSelectStarter,
  hasSavedProgress,
  onStart,
}) => {
  const pokeballIcon = getBallItemIconUrl('poke_ball');

  return (
    <div className="fixed inset-0 z-20 flex flex-col justify-between p-6 md:p-10 pointer-events-none">
      {/* Atmospheric left edge vignette scrim so typography stays crisp without blocking the 3D arena */}
      <div
        aria-hidden="true"
        className="fixed inset-y-0 left-0 w-full max-w-xl bg-gradient-to-r from-slate-950/65 via-slate-950/25 to-transparent -z-10"
      />

      {/* Sleek Title Launcher Panel */}
      <div className="max-w-md hud-panel rounded-2xl p-6 sm:p-7 pointer-events-auto">
        <div className="flex items-center gap-4 pb-5 border-b border-white/10">
          <svg
            viewBox="0 0 48 48"
            className="w-12 h-12 shrink-0 drop-shadow-[0_6px_14px_rgba(239,68,68,0.35)]"
            aria-hidden="true"
          >
            <rect x="4" y="4" width="40" height="40" rx="11" fill="#0f172a" stroke="#f8fafc" strokeWidth="2" />
            <path d="M6 24 H42 V12 A6 6 0 0 0 36 6 H12 A6 6 0 0 0 6 12 Z" fill="#ef4444" />
            <path d="M6 24 H42 V36 A6 6 0 0 1 36 42 H12 A6 6 0 0 1 6 36 Z" fill="#f8fafc" />
            <rect x="6" y="21.5" width="36" height="5" fill="#090e1a" />
            <rect x="18" y="18" width="12" height="12" rx="3.5" fill="#090e1a" />
            <rect x="20.5" y="20.5" width="7" height="7" rx="2" fill="#38bdf8" />
          </svg>
          <div>
            <h1 className="text-3xl font-extrabold tracking-tight text-white leading-none">
              CobbleCraft
            </h1>
            <p className="text-xs text-slate-300 mt-1.5 tracking-wide">
              Végtelen voxel világ · Többjátékos Cobblemon kaland
            </p>
          </div>
        </div>

        <div className="space-y-5 pt-5">
          <div>
            <label htmlFor="trainer-name" className="block text-xs font-semibold text-slate-300 mb-2">
              Edző neve
            </label>
            <input
              id="trainer-name"
              type="text"
              maxLength={20}
              value={trainerName}
              onChange={(e) => onTrainerNameChange(e.target.value)}
              placeholder="Írd be a neved..."
              className="w-full px-4 py-2.5 rounded-xl bg-slate-950/90 border border-white/12 text-white text-sm transition-colors focus:outline-none focus:border-amber-400"
            />
          </div>

          {!hasSavedProgress && (
            <div>
              <span className="block text-xs font-semibold text-slate-300 mb-2.5">
                Válassz kezdő társat
              </span>
              <div className="grid grid-cols-3 gap-2.5">
                {STARTERS.map((st) => {
                  const sp = SPECIES_MAP[st.slug];
                  const active = selectedStarter === st.slug;
                  const typeCfg = TYPE_COLORS[sp.primaryType as PokemonType];
                  return (
                    <button
                      key={st.slug}
                      type="button"
                      onClick={() => onSelectStarter(st.slug)}
                      className={`text-left p-3 rounded-xl border transition-all duration-150 cursor-pointer ${
                        active
                          ? 'bg-slate-800/95 border-amber-400 text-white shadow-[0_0_20px_rgba(251,191,36,0.18)] -translate-y-0.5'
                          : 'hud-subcard text-slate-300 hover:border-white/25 hover:text-white'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-display font-bold text-sm truncate">{sp.name}</span>
                        <span
                          className="w-2.5 h-2.5 rounded-sm shrink-0"
                          style={{ backgroundColor: st.accent }}
                        />
                      </div>
                      <div className="text-[11px] font-mono-num text-slate-400 mt-1">
                        {typeCfg.labelHu} · HP {sp.baseStats.hp}
                      </div>
                    </button>
                  );
                })}
              </div>
              <p className="text-xs text-slate-300/90 mt-2.5">
                {STARTERS.find((s) => s.slug === selectedStarter)?.descHu}
              </p>
            </div>
          )}

          <div className="flex items-center gap-2.5 pt-1">
            <button
              type="button"
              data-start="true"
              onClick={() => onStart(false)}
              className="flex-1 flex items-center justify-center gap-2.5 px-5 py-3 rounded-xl bg-gradient-to-b from-amber-300 to-amber-400 hover:from-amber-200 hover:to-amber-300 text-slate-950 font-display font-extrabold text-base shadow-[0_8px_24px_rgba(251,191,36,0.28)] transition-all duration-150 active:translate-y-0.5 cursor-pointer whitespace-nowrap"
            >
              {pokeballIcon && (
                <img
                  src={pokeballIcon}
                  alt=""
                  referrerPolicy="no-referrer"
                  className="w-5 h-5 pixelated"
                />
              )}
              <span>{hasSavedProgress ? 'Kaland folytatása' : 'Játék indítása'}</span>
            </button>
            {hasSavedProgress && (
              <button
                type="button"
                onClick={() => onStart(true)}
                className="px-4 py-3 rounded-xl hud-subcard hover:border-white/25 text-slate-200 text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >
                Új mentés
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Minimal grounded control legend */}
      <div className="self-center hud-panel rounded-xl px-5 py-2 text-xs text-slate-200 tracking-wide">
        WASD Mozgás · Szóköz Ugrás · E Harc / Gyógyítás · Q Labda · Bal klikk Törés · Jobb klikk Építés · V Nézet
      </div>
    </div>
  );
};
