import React, { useState } from 'react';
import { Heart, X } from 'lucide-react';
import { SPECIES_LIST, SPECIES_MAP } from '../data/speciesRegistry';
import { TYPE_COLORS } from '../game/moves';
import type { PokemonInstance, PokemonType } from '../game/types';

interface PokedexModalProps {
  caughtSlugs: string[];
  seenSlugs: string[];
  party: PokemonInstance[];
  storageBox: PokemonInstance[];
  nearAltar: boolean;
  onHealAll: () => void;
  onSwapWithBox: (partyIdx: number, boxIdx: number) => void;
  onMoveBoxToParty: (boxIdx: number) => void;
  onClose: () => void;
}

export const PokedexModal: React.FC<PokedexModalProps> = ({
  caughtSlugs,
  seenSlugs,
  party,
  storageBox,
  nearAltar,
  onHealAll,
  onSwapWithBox,
  onMoveBoxToParty,
  onClose,
}) => {
  const [tab, setTab] = useState<'dex' | 'box'>('dex');
  const [selectedPartyIdx, setSelectedPartyIdx] = useState(0);

  return (
    <div className="fixed inset-0 z-30 bg-slate-950/75 flex items-center justify-center p-4">
      <div className="w-full max-w-3xl max-h-[85vh] hud-panel rounded-2xl flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10">
          <div className="flex items-center gap-4">
            <h2 className="font-display font-bold text-xl text-white">Pokédex & Tároló</h2>
            <div className="flex gap-1 bg-slate-950/90 p-1 rounded-xl border border-white/10">
              <button
                type="button"
                onClick={() => setTab('dex')}
                className={`px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                  tab === 'dex' ? 'bg-amber-400 text-slate-950' : 'text-slate-300 hover:text-white'
                }`}
              >
                Pokédex ({caughtSlugs.length}/{SPECIES_LIST.length})
              </button>
              <button
                type="button"
                onClick={() => setTab('box')}
                className={`px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                  tab === 'box' ? 'bg-amber-400 text-slate-950' : 'text-slate-300 hover:text-white'
                }`}
              >
                PC Doboz ({storageBox.length})
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {nearAltar && (
              <button
                type="button"
                onClick={onHealAll}
                className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Heart className="w-3.5 h-3.5" />
                <span>Csapat gyógyítása</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Bezárás"
              className="w-8 h-8 rounded-lg hud-subcard hover:border-white/25 text-white flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-5 overflow-y-auto flex-1">
          {tab === 'dex' ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {SPECIES_LIST.map((sp) => {
                const caught = caughtSlugs.includes(sp.slug);
                const seen = caught || seenSlugs.includes(sp.slug);
                const t1 = TYPE_COLORS[sp.primaryType as PokemonType];
                const t2 = sp.secondaryType ? TYPE_COLORS[sp.secondaryType as PokemonType] : null;
                return (
                  <div
                    key={sp.slug}
                    className={`p-3.5 rounded-xl border ${
                      caught
                        ? 'hud-subcard border-emerald-500/40'
                        : 'bg-slate-950/75 border-white/10'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-display font-bold text-base text-white">
                        #{String(sp.dexNumber).padStart(3, '0')} {seen ? sp.name : 'Ismeretlen lény'}
                      </span>
                      <span
                        className={`text-xs font-semibold ${
                          caught ? 'text-emerald-400' : seen ? 'text-amber-300' : 'text-slate-500'
                        }`}
                      >
                        {caught ? 'Befogva' : seen ? 'Látva' : 'Nem felfedezett'}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 mt-2 text-xs">
                      <span className="font-semibold" style={{ color: t1.bg }}>
                        {t1.labelHu}
                      </span>
                      {t2 && (
                        <>
                          <span className="text-slate-600">·</span>
                          <span className="font-semibold" style={{ color: t2.bg }}>
                            {t2.labelHu}
                          </span>
                        </>
                      )}
                      <span className="text-slate-400 font-mono-num ml-auto">
                        HP {sp.baseStats.hp} · ATK {sp.baseStats.attack} · SPD {sp.baseStats.speed}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="space-y-4">
              <div>
                <h3 className="text-xs font-semibold text-slate-300 mb-2">
                  Aktív Csapat (válaszd ki a cserélendő helyet):
                </h3>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {party.map((mon, idx) => {
                    const sp = SPECIES_MAP[mon.speciesSlug];
                    return (
                      <button
                        key={mon.uid}
                        type="button"
                        onClick={() => setSelectedPartyIdx(idx)}
                        className={`p-2.5 rounded-xl border text-left cursor-pointer ${
                          selectedPartyIdx === idx
                            ? 'bg-slate-800 border-amber-400'
                            : 'hud-subcard'
                        }`}
                      >
                        <div className="text-sm font-bold text-white">
                          {sp?.name ?? mon.speciesSlug} Lv.{mon.level}
                        </div>
                        <div className="text-xs font-mono-num text-slate-400">
                          HP {mon.currentHp}/{mon.maxHp}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <h3 className="text-xs font-semibold text-slate-300 mb-2">
                  PC Tároló Doboz:
                </h3>
                {storageBox.length === 0 ? (
                  <p className="text-xs text-slate-400 py-4">
                    A PC dobozod jelenleg üres. Ha több mint 6 lényt fogsz be, automatikusan ide kerülnek.
                  </p>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {storageBox.map((mon, bIdx) => {
                      const sp = SPECIES_MAP[mon.speciesSlug];
                      return (
                        <div
                          key={mon.uid}
                          className="p-2.5 rounded-xl hud-subcard flex flex-col gap-2"
                        >
                          <div className="text-sm font-bold text-white">
                            {sp?.name ?? mon.speciesSlug} Lv.{mon.level}
                          </div>
                          <div className="flex gap-1.5">
                            {party.length < 6 ? (
                              <button
                                type="button"
                                onClick={() => onMoveBoxToParty(bIdx)}
                                className="px-2 py-1 rounded bg-amber-400 text-slate-950 text-xs font-semibold cursor-pointer"
                              >
                                Csapatba tesz
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => onSwapWithBox(selectedPartyIdx, bIdx)}
                                className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-amber-300 text-xs font-semibold cursor-pointer"
                              >
                                Csere #{selectedPartyIdx + 1} hellyel
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
