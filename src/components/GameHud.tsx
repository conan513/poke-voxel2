import React, { useState } from 'react';
import {
  BookOpen,
  CloudFog,
  CloudLightning,
  CloudRain,
  Eye,
  MessageSquare,
  Moon,
  Pause,
  Send,
  Snowflake,
  Sun,
  Sunrise,
  Sunset,
  Swords,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { SPECIES_MAP } from '../data/speciesRegistry';
import { TYPE_COLORS } from '../game/moves';
import type {
  BagInventory,
  ChatMessage,
  PokemonInstance,
  PokemonType,
  RemotePlayerState,
  SeasonId,
  TimeOfDayPhase,
  WeatherId,
  WorldEnvironmentState,
} from '../game/types';
import type { HudSnapshot } from '../three/voxelWorldEngine';
import { getBallItemIconUrl } from '../three/cobblemonAssets';
import { BARE_BONES_TEXTURES } from '../assets/bareBonesTextures';
import {
  SEASON_LABELS_HU,
  SEASONS_ORDER,
  WEATHER_LABELS_HU,
  WEATHERS_ORDER,
} from '../world/environment';

export interface HotbarSlot {
  id: 'poke_ball' | 'great_ball' | 'ultra_ball' | 'grass_block' | 'stone_block' | 'wood_block';
  labelHu: string;
  iconUrl?: string;
  shortColor?: string;
  isBall: boolean;
}

export const HOTBAR_SLOTS: HotbarSlot[] = [
  { id: 'poke_ball', labelHu: 'Pokélabda', shortColor: '#ef4444', isBall: true },
  { id: 'great_ball', labelHu: 'Nagy Labda', shortColor: '#3b82f6', isBall: true },
  { id: 'ultra_ball', labelHu: 'Ultra Labda', shortColor: '#f59e0b', isBall: true },
  { id: 'grass_block', labelHu: 'Fűblokk', iconUrl: BARE_BONES_TEXTURES.hotbarGrass, isBall: false },
  { id: 'stone_block', labelHu: 'Kőblokk', iconUrl: BARE_BONES_TEXTURES.hotbarStone, isBall: false },
  { id: 'wood_block', labelHu: 'Tölgyfa', iconUrl: BARE_BONES_TEXTURES.hotbarWood, isBall: false },
];

const TIME_PRESETS: Array<{ phase: TimeOfDayPhase; label: string; minutes: number }> = [
  { phase: 'dawn', label: 'Hajnal', minutes: 365 },
  { phase: 'day', label: 'Nappal', minutes: 720 },
  { phase: 'dusk', label: 'Naplemente', minutes: 1095 },
  { phase: 'night', label: 'Éjszaka', minutes: 1380 },
];

function EnvironmentIcon({ phase, weather }: { phase: TimeOfDayPhase; weather: WeatherId }) {
  if (weather === 'storm') return <CloudLightning className="w-4 h-4 text-amber-300" />;
  if (weather === 'rain') return <CloudRain className="w-4 h-4 text-sky-400" />;
  if (weather === 'snow') return <Snowflake className="w-4 h-4 text-cyan-200" />;
  if (weather === 'fog') return <CloudFog className="w-4 h-4 text-slate-300" />;
  if (phase === 'night') return <Moon className="w-4 h-4 text-indigo-300" />;
  if (phase === 'dawn') return <Sunrise className="w-4 h-4 text-amber-300" />;
  if (phase === 'dusk') return <Sunset className="w-4 h-4 text-orange-400" />;
  return <Sun className="w-4 h-4 text-amber-300" />;
}

interface GameHudProps {
  hud: HudSnapshot;
  party: PokemonInstance[];
  activePartyIndex: number;
  onSelectPartyIndex: (idx: number) => void;
  bag: BagInventory;
  selectedHotbar: number;
  onSelectHotbar: (idx: number) => void;
  onlinePlayers: RemotePlayerState[];
  chatMessages: ChatMessage[];
  onSendChat: (text: string) => void;
  onChallengePlayer: (player: RemotePlayerState) => void;
  muted: boolean;
  onToggleMute: () => void;
  onToggleCamera: () => void;
  onOpenPokedex: () => void;
  onPause: () => void;
  onTriggerInteract: () => void;
  onUpdateEnvironment: (patch: Partial<WorldEnvironmentState>) => void;
  statusBanner: string | null;
}

export const GameHud: React.FC<GameHudProps> = ({
  hud,
  party,
  activePartyIndex,
  onSelectPartyIndex,
  bag,
  selectedHotbar,
  onSelectHotbar,
  onlinePlayers,
  chatMessages,
  onSendChat,
  onChallengePlayer,
  muted,
  onToggleMute,
  onToggleCamera,
  onOpenPokedex,
  onPause,
  onTriggerInteract,
  onUpdateEnvironment,
  statusBanner,
}) => {
  const [chatOpen, setChatOpen] = useState(false);
  const [envOpen, setEnvOpen] = useState(false);
  const [chatText, setChatText] = useState('');

  const handleChatSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatText.trim()) return;
    onSendChat(chatText);
    setChatText('');
  };

  let promptLabel: string | null = null;
  if (hud.targetWild) {
    const sp = SPECIES_MAP[hud.targetWild.speciesSlug];
    promptLabel = `[E] Harc: Vad ${sp?.name ?? hud.targetWild.speciesSlug} (Lv. ${hud.targetWild.level})`;
  } else if (hud.targetPlayer) {
    promptLabel = `[E] PvP Kihívás: ${hud.targetPlayer.name}`;
  } else if (hud.nearAltar) {
    promptLabel = '[E] Gyógyító Oltár — Csapat teljes gyógyítása';
  }

  return (
    <div className="fixed inset-0 z-10 pointer-events-none flex flex-col justify-between p-3 sm:p-4">
      {/* Top Row: Left Party Strip + Right Utility & Telemetry */}
      <div className="flex items-start justify-between gap-2 sm:gap-4">
        {/* Party Roster */}
        <div className="hud-panel rounded-2xl p-2 flex flex-col gap-1.5 pointer-events-auto w-[152px] sm:w-[224px] shrink-0">
          <div className="flex items-center justify-between px-1.5 text-[11px] text-slate-300">
            <span className="font-display font-bold text-white tracking-wide">Csapat</span>
            <span className="font-mono-num text-slate-400">{party.length}/6</span>
          </div>
          {party.map((mon, idx) => {
            const sp = SPECIES_MAP[mon.speciesSlug];
            const isSelected = idx === activePartyIndex;
            const hpPct = Math.max(0, Math.min(100, (mon.currentHp / mon.maxHp) * 100));
            const typeColor = TYPE_COLORS[(sp?.primaryType ?? 'normal') as PokemonType].bg;
            return (
              <button
                key={mon.uid}
                type="button"
                onClick={() => onSelectPartyIndex(idx)}
                className={`flex items-center gap-2.5 px-2.5 py-1.5 rounded-xl text-left transition-all duration-150 cursor-pointer ${
                  isSelected
                    ? 'bg-slate-800/95 border border-amber-400/80 shadow-[0_0_16px_rgba(251,191,36,0.12)]'
                    : 'hud-subcard hover:border-white/20'
                }`}
              >
                <span
                  className="w-2 h-6 rounded-sm shrink-0"
                  style={{ backgroundColor: typeColor }}
                />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-white truncate">
                      {sp?.name ?? mon.speciesSlug}
                      {mon.shiny ? ' *' : ''}
                    </span>
                    <span className="font-mono-num text-[11px] text-slate-300 shrink-0">
                      Lv.{mon.level}
                    </span>
                  </div>
                  <div className="w-full h-1.5 bg-slate-950/90 rounded-full overflow-hidden mt-1.5">
                    <div
                      className="h-full transition-all duration-300"
                      style={{
                        width: `${hpPct}%`,
                        backgroundColor: hpPct > 50 ? '#22c55e' : hpPct > 20 ? '#f59e0b' : '#ef4444',
                      }}
                    />
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        {/* Top-Right Status + Action Buttons */}
        <div className="flex flex-col items-end gap-2 min-w-0 relative">
          <div className="flex flex-wrap items-center justify-end gap-2 pointer-events-auto">
            <div className="hidden lg:flex hud-panel rounded-xl px-3.5 py-2 text-xs text-slate-200 items-center gap-2 whitespace-nowrap">
              <span className="font-semibold text-white">{hud.biomeLabel}</span>
              <span className="text-slate-500">·</span>
              <span className="font-mono-num text-sky-200">{hud.clockLabel}</span>
              <span className="text-slate-300">{hud.timePhaseLabel}</span>
              <span className="text-slate-500">·</span>
              <span className="text-emerald-300">{hud.seasonLabel}</span>
              <span className="text-slate-500">·</span>
              <span className="text-slate-200">{hud.weatherLabel}</span>
              <span className="hidden 2xl:inline text-slate-500">·</span>
              <span className="hidden 2xl:inline font-mono-num text-slate-300">
                X:{hud.x} Y:{hud.y} Z:{hud.z}
              </span>
              <span className="text-slate-500">·</span>
              <span className="font-mono-num text-amber-300">
                {onlinePlayers.length} Edző
              </span>
            </div>

            <button
              type="button"
              onClick={(e) => {
                e.currentTarget.blur();
                setEnvOpen((o) => !o);
              }}
              tabIndex={-1}
              aria-label="Napszak, évszak és időjárás"
              title="Környezet beállítása"
              className={`h-9 px-3 rounded-xl hud-panel text-white flex items-center gap-1.5 text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap ${
                envOpen ? 'border-amber-400/80' : 'hover:border-amber-400/50'
              }`}
            >
              <EnvironmentIcon phase={hud.timePhase} weather={hud.weather} />
              <span className="hidden sm:inline">Környezet</span>
            </button>

            <button
              type="button"
              onClick={onOpenPokedex}
              tabIndex={-1}
              aria-label="Pokédex és Táska"
              title="Pokédex és Táska [X]"
              className="h-9 px-3 rounded-xl hud-panel hover:border-amber-400/50 text-white flex items-center gap-1.5 text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap"
            >
              <BookOpen className="w-4 h-4 text-amber-400" />
              <span className="hidden sm:inline">Pokédex [X]</span>
            </button>

            <button
              type="button"
              onClick={(e) => {
                e.currentTarget.blur();
                onToggleCamera();
              }}
              tabIndex={-1}
              aria-label="Kamera nézet váltása"
              title="Kamera nézet [V]"
              className="w-9 h-9 rounded-xl hud-panel hover:border-white/30 text-white flex items-center justify-center cursor-pointer transition-colors"
            >
              <Eye className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={(e) => {
                e.currentTarget.blur();
                onToggleMute();
              }}
              tabIndex={-1}
              aria-label={muted ? 'Hang bekapcsolása' : 'Hang némítása'}
              title="Hang [M]"
              className="w-9 h-9 rounded-xl hud-panel hover:border-white/30 text-white flex items-center justify-center cursor-pointer transition-colors"
            >
              {muted ? <VolumeX className="w-4 h-4 text-rose-400" /> : <Volume2 className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={(e) => {
                e.currentTarget.blur();
                onPause();
              }}
              tabIndex={-1}
              aria-label="Szünet"
              title="Szünet [P]"
              className="w-9 h-9 rounded-xl hud-panel hover:border-white/30 text-white flex items-center justify-center cursor-pointer transition-colors"
            >
              <Pause className="w-4 h-4" />
            </button>
          </div>

          {envOpen && (
            <div className="pointer-events-auto hud-panel rounded-2xl p-3.5 w-72 flex flex-col gap-3 shadow-2xl">
              <div className="flex items-center justify-between border-b border-white/10 pb-2">
                <span className="font-display font-bold text-xs text-white tracking-wide">
                  Világkörnyezet
                </span>
                <span className="font-mono-num text-[11px] text-amber-300">
                  {hud.dayCount}. nap · {hud.clockLabel}
                </span>
              </div>

              <div>
                <div className="text-[11px] text-slate-400 font-medium mb-1.5">Napszak</div>
                <div className="grid grid-cols-2 gap-1.5">
                  {TIME_PRESETS.map((preset) => {
                    const active = hud.timePhase === preset.phase;
                    return (
                      <button
                        key={preset.phase}
                        type="button"
                        onClick={() => onUpdateEnvironment({ timeMinutes: preset.minutes })}
                        className={`px-2.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
                          active
                            ? 'bg-amber-400 text-slate-950 font-bold'
                            : 'hud-subcard text-slate-200 hover:border-white/25'
                        }`}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="text-[11px] text-slate-400 font-medium mb-1.5">Évszak</div>
                <div className="grid grid-cols-2 gap-1.5">
                  {SEASONS_ORDER.map((s: SeasonId) => {
                    const active = hud.season === s;
                    return (
                      <button
                        key={s}
                        type="button"
                        onClick={() => onUpdateEnvironment({ season: s })}
                        className={`px-2.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
                          active
                            ? 'bg-emerald-400 text-slate-950 font-bold'
                            : 'hud-subcard text-slate-200 hover:border-white/25'
                        }`}
                      >
                        {SEASON_LABELS_HU[s]}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="text-[11px] text-slate-400 font-medium mb-1.5">Időjárás</div>
                <div className="grid grid-cols-3 gap-1.5">
                  {WEATHERS_ORDER.map((w: WeatherId) => {
                    const active = hud.weather === w;
                    return (
                      <button
                        key={w}
                        type="button"
                        onClick={() => onUpdateEnvironment({ weather: w })}
                        className={`px-2 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
                          active
                            ? 'bg-sky-400 text-slate-950 font-bold'
                            : 'hud-subcard text-slate-200 hover:border-white/25'
                        }`}
                      >
                        {WEATHER_LABELS_HU[w]}
                      </button>
                    );
                  })}
                </div>
              </div>

              <button
                type="button"
                onClick={() => onUpdateEnvironment({ autoCycle: !hud.autoCycle })}
                className={`w-full py-1.5 px-3 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                  hud.autoCycle
                    ? 'bg-slate-800 border border-emerald-400/60 text-emerald-300'
                    : 'hud-subcard text-slate-300 hover:border-white/25'
                }`}
              >
                Automatikus ciklus: {hud.autoCycle ? 'Be' : 'Ki'}
              </button>
            </div>
          )}

          {statusBanner && (
            <div className="hud-panel border-amber-400/50 text-amber-200 px-3.5 py-2 rounded-xl text-xs font-semibold">
              {statusBanner}
            </div>
          )}
        </div>
      </div>

      {/* Center Minimal Reticle + Contextual Action Trigger */}
      <div className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none flex flex-col items-center gap-3">
        <div className="w-4 h-4 flex items-center justify-center">
          <div className="w-3 h-0.5 bg-white/85 rounded-full shadow-[0_0_4px_rgba(0,0,0,0.8)]" />
          <div className="w-0.5 h-3 bg-white/85 rounded-full shadow-[0_0_4px_rgba(0,0,0,0.8)] absolute" />
        </div>
        {promptLabel && (
          <button
            type="button"
            onClick={onTriggerInteract}
            className="pointer-events-auto mt-3 px-4 py-1.5 rounded-xl hud-panel border-amber-400/80 text-amber-200 text-xs font-semibold cursor-pointer hover:border-amber-300 transition-colors whitespace-nowrap"
          >
            {promptLabel}
          </button>
        )}
      </div>

      {/* Bottom Row: Chat Drawer + Modern Hotbar */}
      <div className="flex flex-col-reverse sm:flex-row sm:items-end justify-between gap-2 sm:gap-4">
        <div className="pointer-events-auto flex flex-col items-start gap-2 w-full sm:max-w-xs sm:w-72">
          {chatOpen && (
            <div className="w-full hud-panel rounded-2xl p-3 flex flex-col gap-2.5">
              <div className="flex items-center justify-between text-xs border-b border-white/10 pb-1.5">
                <span className="font-display font-bold text-white">Többjátékos Chat</span>
                <span className="font-mono-num text-slate-400">{onlinePlayers.length} online</span>
              </div>

              {onlinePlayers.length > 1 && (
                <div className="flex flex-wrap gap-1.5">
                  {onlinePlayers.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => onChallengePlayer(p)}
                      className="flex items-center gap-1 px-2 py-1 rounded-lg hud-subcard hover:border-amber-400/50 text-[11px] text-amber-300 cursor-pointer"
                      title={`PvP kihívás: ${p.name}`}
                    >
                      <Swords className="w-3 h-3" />
                      <span>{p.name}</span>
                    </button>
                  ))}
                </div>
              )}

              <div className="max-h-36 overflow-y-auto space-y-1 text-xs pr-1">
                {chatMessages.map((m) => (
                  <div key={m.id} className={m.system ? 'text-amber-300/90' : 'text-slate-200'}>
                    {!m.system && <span className="font-semibold text-white">{m.senderName}: </span>}
                    <span>{m.text}</span>
                  </div>
                ))}
              </div>

              <form onSubmit={handleChatSubmit} className="flex gap-1.5">
                <input
                  type="text"
                  value={chatText}
                  onChange={(e) => setChatText(e.target.value)}
                  placeholder="Üzenet küldése..."
                  className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-slate-950/90 border border-white/12 text-xs text-white focus:outline-none focus:border-amber-400"
                />
                <button
                  type="submit"
                  aria-label="Üzenet küldése"
                  className="px-2.5 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                </button>
              </form>
            </div>
          )}

          <button
            type="button"
            onClick={() => setChatOpen((o) => !o)}
            className="px-3.5 py-2 rounded-xl hud-panel hover:border-white/25 text-xs font-medium text-slate-200 flex items-center gap-2 cursor-pointer whitespace-nowrap"
          >
            <MessageSquare className="w-3.5 h-3.5 text-sky-400" />
            <span>{chatOpen ? 'Chat elrejtése' : 'Chat & Edzők'}</span>
          </button>
        </div>

        {/* Sleek Hotbar Dock */}
        <div className="pointer-events-auto hud-panel rounded-2xl p-1.5 flex items-center justify-center gap-1.5 mx-auto max-w-full">
          {HOTBAR_SLOTS.map((slot, idx) => {
            const count = bag[slot.id] ?? 0;
            const active = selectedHotbar === idx;
            const iconUrl = slot.isBall ? getBallItemIconUrl(slot.id as 'poke_ball') : slot.iconUrl;
            return (
              <button
                key={slot.id}
                type="button"
                onClick={() => onSelectHotbar(idx)}
                title={`${slot.labelHu} [${idx + 1}]`}
                className={`relative w-[56px] h-[60px] sm:w-[70px] sm:h-[68px] rounded-xl border flex flex-col items-center justify-between py-1.5 px-1.5 transition-all duration-150 cursor-pointer shrink-0 ${
                  active
                    ? 'bg-slate-800/95 border-amber-400 -translate-y-0.5 shadow-[0_0_16px_rgba(251,191,36,0.2)]'
                    : 'hud-subcard hover:border-white/25'
                }`}
              >
                <div className="w-full flex items-center justify-between leading-none">
                  <span className="text-[10px] font-mono-num text-slate-400">{idx + 1}</span>
                  <span className="text-[10px] font-mono-num font-bold text-amber-300">{count}</span>
                </div>
                {iconUrl ? (
                  <img
                    src={iconUrl}
                    alt={slot.labelHu}
                    referrerPolicy="no-referrer"
                    className="w-6 h-6 sm:w-7 sm:h-7 pixelated"
                  />
                ) : (
                  <div
                    className="w-5 h-5 sm:w-6 sm:h-6 rounded-sm border border-white/15 shadow-inner"
                    style={{ backgroundColor: slot.shortColor ?? '#ffffff' }}
                  />
                )}
                <span className="text-[9px] sm:text-[10px] text-slate-200 truncate w-full text-center leading-tight">
                  {slot.labelHu.split(' ')[0]}
                </span>
              </button>
            );
          })}
        </div>

        <div className="w-72 hidden md:flex justify-end">
          <div className="hud-panel rounded-xl px-3.5 py-2 text-[11px] text-slate-300">
            Húzd az egeret vagy kattints duplán a forgáshoz
          </div>
        </div>
      </div>
    </div>
  );
};
