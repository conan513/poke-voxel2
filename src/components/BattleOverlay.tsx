import React, { useState } from 'react';
import { SPECIES_MAP } from '../data/speciesRegistry';
import {
  BALL_CONFIG,
  calculateCatchProbability,
  getSpeciesTypes,
  statusLabelHu,
} from '../game/battleEngine';
import { TYPE_COLORS, getMove, getTypeEffectiveness } from '../game/moves';
import type {
  BagInventory,
  BallType,
  BattleState,
  PokemonInstance,
  PokemonType,
} from '../game/types';
import { getBallItemIconUrl } from '../three/cobblemonAssets';

export interface BattleHitPopup {
  side: 'player' | 'enemy';
  text: string;
  tone: 'hit' | 'crit' | 'super' | 'weak' | 'heal' | 'miss';
}

interface BattleOverlayProps {
  battle: BattleState;
  party: PokemonInstance[];
  bag: BagInventory;
  hitPopup?: BattleHitPopup | null;
  onUseMove: (moveIndex: number) => void;
  onThrowBall: (ball: BallType) => void;
  onUsePotion: (kind: 'potion' | 'super_potion') => void;
  onSwitchPokemon: (partyIndex: number) => void;
  onFlee: () => void;
  onCloseAfterEnd: () => void;
}

type BattleMenu = 'command' | 'moves' | 'bag' | 'party';
type ButtonTone = 'fight' | 'bag' | 'party' | 'run' | 'neutral';

const HIT_POPUP_TONES: Record<BattleHitPopup['tone'], string> = {
  hit: 'bg-amber-300',
  crit: 'bg-rose-300',
  super: 'bg-emerald-300',
  weak: 'bg-slate-300',
  heal: 'bg-sky-300',
  miss: 'bg-slate-400',
};

const BUTTON_TONES: Record<ButtonTone, string> = {
  fight: 'bg-[#ee8b91] hover:bg-[#f5a0a4]',
  bag: 'bg-[#dfa64d] hover:bg-[#edba68]',
  party: 'bg-[#79ad68] hover:bg-[#8bc17a]',
  run: 'bg-[#6ba3c4] hover:bg-[#82b6d2]',
  neutral: 'bg-[#e2e4e6] hover:bg-white',
};

const RETRO_BUTTON =
  'min-w-0 border-[3px] border-[#34404b] rounded-md px-2 py-1 text-slate-900 font-mono font-bold text-[clamp(0.65rem,1.5vw,0.9rem)] leading-tight shadow-[inset_0_2px_0_rgba(255,255,255,0.75),0_2px_0_rgba(0,0,0,0.2)] transition-colors disabled:cursor-not-allowed disabled:opacity-45';

function BattleButton({
  tone,
  className = '',
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { tone: ButtonTone }) {
  return (
    <button
      type="button"
      className={`${RETRO_BUTTON} ${BUTTON_TONES[tone]} ${className}`}
      {...props}
    />
  );
}

function HpBar({ percentage }: { percentage: number }) {
  const color = percentage > 50 ? '#55a451' : percentage > 20 ? '#e2b344' : '#d75750';
  return (
    <div className="h-2.5 flex-1 border border-[#34404b] bg-[#c4c6c6] p-[1px]">
      <div className="h-full transition-[width] duration-300" style={{ width: `${percentage}%`, backgroundColor: color }} />
    </div>
  );
}

export const BattleOverlay: React.FC<BattleOverlayProps> = ({
  battle,
  party,
  bag,
  hitPopup,
  onUseMove,
  onThrowBall,
  onUsePotion,
  onSwitchPokemon,
  onFlee,
  onCloseAfterEnd,
}) => {
  const [menu, setMenu] = useState<BattleMenu>('command');

  const playerMon = party[battle.playerPartyIndex];
  const enemyMon = battle.enemyPokemon;
  const playerSp = SPECIES_MAP[playerMon.speciesSlug];
  const enemySp = SPECIES_MAP[enemyMon.speciesSlug];
  const enemyTypes = getSpeciesTypes(enemyMon.speciesSlug);
  const playerHpPct = Math.max(0, Math.min(100, (playerMon.currentHp / playerMon.maxHp) * 100));
  const enemyHpPct = Math.max(0, Math.min(100, (enemyMon.currentHp / enemyMon.maxHp) * 100));
  const latestLog = battle.logs[battle.logs.length - 1] ?? '';
  const isAnimating = battle.phase === 'animating';
  const isFinished =
    battle.phase === 'victory' ||
    battle.phase === 'defeat' ||
    battle.phase === 'captured' ||
    battle.phase === 'fled';
  const balls: BallType[] = ['poke_ball', 'great_ball', 'ultra_ball', 'master_ball', 'heal_ball'];
  const playerName = playerSp?.name ?? playerMon.speciesSlug;

  const prompt = isFinished
    ? battle.phase === 'captured'
      ? 'Sikerült befogni a Pokémont!'
      : battle.phase === 'victory'
        ? 'Győzelem!'
        : battle.phase === 'defeat'
          ? 'Vereség — csapatod az Oltárnál gyógyul.'
          : 'Sikeresen elmenekültél.'
    : battle.waitingForPvpMove
      ? 'Várakozás az ellenfél lépésére...'
      : isAnimating
      ? latestLog
      : menu === 'command'
        ? `Mit tegyen ${playerName}?`
        : menu === 'moves'
          ? 'Válassz támadást.'
          : menu === 'bag'
            ? 'Válassz tárgyat.'
            : 'Válassz Pokémont.';

  return (
    <div
      data-testid="battle-overlay"
      data-battle-phase={battle.phase}
      data-battle-menu={menu}
      className="pointer-events-none fixed inset-0 z-20"
    >
      <div className="pointer-events-none absolute left-4 top-4 w-[min(17rem,48vw)] border-[3px] border-[#34404b] bg-[#f1f0e7] px-3 py-2 text-[#303844] shadow-[inset_0_0_0_2px_white,0_3px_0_rgba(0,0,0,0.3)] sm:left-6 sm:top-6">
        {hitPopup?.side === 'enemy' && (
          <div
            className={`absolute -bottom-3 right-2 border-2 border-[#34404b] px-2 py-0.5 font-mono text-xs font-bold ${HIT_POPUP_TONES[hitPopup.tone]}`}
          >
            {hitPopup.text}
          </div>
        )}
        <div className="flex items-center justify-between gap-2 font-mono text-[clamp(0.7rem,1.6vw,0.95rem)] font-bold">
          <span className="truncate">
            {battle.mode === 'wild' ? 'Vad ' : `${battle.pvpOpponentName}: `}
            {enemySp?.name ?? enemyMon.speciesSlug}
            {enemyMon.shiny ? ' *' : ''}
          </span>
          <span className="shrink-0">Lv.{enemyMon.level}</span>
        </div>
        <div className="mt-1 flex items-center gap-2">
          <span className="font-mono text-[10px] font-bold text-[#ad7b16]">HP</span>
          <HpBar percentage={enemyHpPct} />
          {enemyMon.status !== 'none' && (
            <span className="shrink-0 border border-[#34404b] bg-[#edaaaa] px-1 font-mono text-[9px] font-bold">
              {statusLabelHu(enemyMon.status)}
            </span>
          )}
        </div>
        <div className="mt-1 flex gap-2 font-mono text-[9px] font-semibold text-slate-600">
          {enemyTypes.map((type) => (
            <span key={type} style={{ color: TYPE_COLORS[type].bg }}>
              {TYPE_COLORS[type].labelHu}
            </span>
          ))}
        </div>
      </div>

      <div className="pointer-events-none absolute bottom-[calc(23vh+1.25rem)] right-4 w-[min(17rem,48vw)] border-[3px] border-[#34404b] bg-[#f1f0e7] px-3 py-2 text-[#303844] shadow-[inset_0_0_0_2px_white,0_3px_0_rgba(0,0,0,0.3)] sm:right-6">
        {hitPopup?.side === 'player' && (
          <div
            className={`absolute -bottom-3 left-2 border-2 border-[#34404b] px-2 py-0.5 font-mono text-xs font-bold ${HIT_POPUP_TONES[hitPopup.tone]}`}
          >
            {hitPopup.text}
          </div>
        )}
        <div className="flex items-center justify-between gap-2 font-mono text-[clamp(0.7rem,1.6vw,0.95rem)] font-bold">
          <span className="truncate">
            {playerName}
            {playerMon.shiny ? ' *' : ''}
          </span>
          <span className="shrink-0">Lv.{playerMon.level}</span>
        </div>
        <div className="mt-1 flex gap-2 font-mono text-[9px] font-semibold text-slate-600">
          {getSpeciesTypes(playerMon.speciesSlug).map((type) => (
            <span key={type} style={{ color: TYPE_COLORS[type].bg }}>
              {TYPE_COLORS[type].labelHu}
            </span>
          ))}
        </div>
        <div className="mt-1 flex items-center gap-2">
          <span className="font-mono text-[10px] font-bold text-[#ad7b16]">HP</span>
          <HpBar percentage={playerHpPct} />
          <span className="shrink-0 font-mono text-[10px] font-bold">
            {playerMon.currentHp}/{playerMon.maxHp}
          </span>
        </div>
        <div className="mt-1 h-1 border border-[#34404b] bg-[#c4c6c6] p-[1px]">
          <div
            className="h-full bg-[#6fa9c8] transition-[width] duration-300"
            style={{
              width: `${Math.max(0, Math.min(100, (playerMon.xp / Math.max(1, playerMon.nextLevelXp)) * 100))}%`,
            }}
          />
        </div>
      </div>

      <div className="pointer-events-auto absolute inset-x-0 bottom-0 h-[23vh] min-h-[88px] max-h-[184px] border-t-[4px] border-[#28333d] bg-[#34414b]/95 p-2 sm:p-3">
        <div className="grid h-full grid-cols-2 gap-2 sm:gap-3">
          <div className="flex min-w-0 flex-col justify-center border-[3px] border-[#34404b] bg-[#f1f0e7] px-3 py-2 text-[#303844] shadow-[inset_0_0_0_2px_white] sm:px-5">
            <p className="line-clamp-2 font-mono text-[clamp(0.75rem,2.1vw,1.15rem)] font-bold leading-snug">
              {prompt}
            </p>
            {!isFinished && !isAnimating && latestLog && (
              <p className="mt-1 line-clamp-1 font-mono text-[clamp(0.55rem,1.2vw,0.72rem)] text-slate-600">
                {latestLog}
              </p>
            )}
          </div>

          <div className="relative min-w-0">
            {menu !== 'command' && !isFinished && (
              <button
                type="button"
                onClick={() => setMenu('command')}
                className="absolute -top-6 right-0 z-10 border-2 border-[#34404b] bg-[#f1f0e7] px-2 py-0.5 font-mono text-[10px] font-bold text-slate-800"
              >
                ‹ Vissza
              </button>
            )}

            {isFinished ? (
              <div className="grid h-full grid-cols-1">
                <BattleButton tone="fight" onClick={onCloseAfterEnd}>
                  Vissza a világba
                </BattleButton>
              </div>
            ) : menu === 'command' ? (
              <div className="grid h-full grid-cols-2 grid-rows-2 gap-1.5 sm:gap-2">
                <BattleButton
                  tone="fight"
                  disabled={isAnimating || battle.waitingForPvpMove}
                  onClick={() => setMenu('moves')}
                >
                  Támadás
                </BattleButton>
                <BattleButton
                  tone="bag"
                  disabled={isAnimating || battle.waitingForPvpMove || battle.mode !== 'wild'}
                  onClick={() => setMenu('bag')}
                >
                  Táska
                </BattleButton>
                <BattleButton
                  tone="party"
                  disabled={isAnimating || battle.waitingForPvpMove}
                  onClick={() => setMenu('party')}
                >
                  Pokémon
                </BattleButton>
                <BattleButton
                  tone="run"
                  disabled={isAnimating || battle.waitingForPvpMove || battle.mode !== 'wild'}
                  onClick={onFlee}
                >
                  Menekülés
                </BattleButton>
              </div>
            ) : menu === 'moves' ? (
              <div className="grid h-full grid-cols-2 grid-rows-2 gap-1.5 sm:gap-2">
                {playerMon.moves.slice(0, 4).map((move, index) => {
                  const definition = getMove(move.moveId);
                  const typeColor = TYPE_COLORS[definition.type as PokemonType];
                  const effectiveness =
                    definition.category === 'status'
                      ? 1
                      : getTypeEffectiveness(definition.type, enemyTypes);
                  return (
                    <BattleButton
                      key={move.moveId}
                      tone="neutral"
                      disabled={isAnimating || battle.waitingForPvpMove || move.pp <= 0}
                      onClick={() => {
                        setMenu('command');
                        onUseMove(index);
                      }}
                      className="flex flex-col items-start justify-center text-left"
                    >
                      <span className="w-full truncate">{definition.huName}</span>
                      <span className="flex w-full items-center justify-between gap-1 font-mono text-[9px] font-medium">
                        <span style={{ color: typeColor.bg }}>{typeColor.labelHu}</span>
                        <span>PP {move.pp}/{move.maxPp}</span>
                        {effectiveness >= 2 && <span className="text-emerald-700">2×</span>}
                        {effectiveness > 0 && effectiveness < 1 && <span className="text-amber-700">½×</span>}
                        {effectiveness === 0 && <span className="text-rose-700">0×</span>}
                      </span>
                    </BattleButton>
                  );
                })}
              </div>
            ) : menu === 'bag' ? (
              <div className="grid h-full grid-cols-2 grid-rows-3 gap-1.5 sm:gap-2">
                {balls.map((ball) => {
                  const count = bag[ball];
                  const iconUrl = getBallItemIconUrl(ball);
                  const catchChance = Math.round(calculateCatchProbability(enemyMon, ball) * 100);
                  return (
                    <BattleButton
                      key={ball}
                      tone="neutral"
                      disabled={isAnimating || count <= 0}
                      onClick={() => {
                        setMenu('command');
                        onThrowBall(ball);
                      }}
                      className="flex items-center justify-center gap-1.5 text-left"
                    >
                      {iconUrl && (
                        <img src={iconUrl} alt="" className="h-5 w-5 shrink-0 pixelated" />
                      )}
                      <span className="min-w-0 truncate text-[clamp(0.55rem,1.2vw,0.72rem)]">
                        {BALL_CONFIG[ball].labelHu} ({count})
                        <span className="block font-mono text-[9px] font-normal text-slate-600">
                          ~{catchChance}%
                        </span>
                      </span>
                    </BattleButton>
                  );
                })}
                <BattleButton
                  tone="neutral"
                  disabled={isAnimating || bag.potion <= 0 || playerMon.currentHp >= playerMon.maxHp}
                  onClick={() => {
                    setMenu('command');
                    onUsePotion('potion');
                  }}
                  className="flex flex-col items-center justify-center text-[clamp(0.55rem,1.2vw,0.72rem)]"
                >
                  Bájital ({bag.potion})
                  <span className="font-mono text-[9px] font-normal">+25 HP</span>
                </BattleButton>
              </div>
            ) : (
              <div className="grid h-full grid-cols-2 grid-rows-3 gap-1.5 sm:gap-2">
                {party.slice(0, 6).map((pokemon, index) => {
                  const species = SPECIES_MAP[pokemon.speciesSlug];
                  const disabled =
                    isAnimating ||
                    battle.waitingForPvpMove ||
                    index === battle.playerPartyIndex ||
                    pokemon.currentHp <= 0;
                  return (
                    <BattleButton
                      key={pokemon.uid}
                      tone="neutral"
                      disabled={disabled}
                      onClick={() => {
                        setMenu('command');
                        onSwitchPokemon(index);
                      }}
                      className="flex flex-col items-start justify-center text-left text-[clamp(0.55rem,1.2vw,0.72rem)]"
                    >
                      <span className="w-full truncate">
                        {species?.name ?? pokemon.speciesSlug} Lv.{pokemon.level}
                      </span>
                      <span className="font-mono text-[9px] font-normal">
                        HP {pokemon.currentHp}/{pokemon.maxHp}
                      </span>
                    </BattleButton>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
