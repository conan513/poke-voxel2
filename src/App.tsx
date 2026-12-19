import React, { useCallback, useEffect, useRef, useState } from 'react';
import { soundEngine } from './audio/soundEngine';
import { type BattleHitPopup, BattleOverlay } from './components/BattleOverlay';
import { GameHud, HOTBAR_SLOTS } from './components/GameHud';
import { PauseModal } from './components/PauseModal';
import { PokedexModal } from './components/PokedexModal';
import { type StarterSlug, TitleScreen } from './components/TitleScreen';
import { SPECIES_MAP } from './data/speciesRegistry';
import {
  type BattleTurnEvent,
  createPokemonInstance,
  executeBattleTurn,
  executeThrowBallTurn,
} from './game/battleEngine';
import type {
  BagInventory,
  BallType,
  BattleState,
  BlockId,
  ChatMessage,
  PokemonInstance,
  PokemonWorldPose,
  RemotePlayerState,
  WildSpawnEntity,
  WorldEnvironmentState,
} from './game/types';
import { MultiplayerClient } from './network/multiplayerClient';
import { getMoveVisualStyle } from './three/battleChoreography';
import { getCompanionOffset } from './three/companionPosition';
import {
  type AntiAliasingMode,
  type HudSnapshot,
  VoxelWorldEngine,
} from './three/voxelWorldEngine';
import { DEFAULT_ENVIRONMENT } from './world/environment';
import { getSpawnPoint } from './world/terrain';

const SAVE_KEY = 'cobblecraft_save_v1';

interface SavedTrainerData {
  trainerName: string;
  party: PokemonInstance[];
  storageBox: PokemonInstance[];
  bag: BagInventory;
  caughtSlugs: string[];
  seenSlugs: string[];
}

function defaultBag(): BagInventory {
  return {
    poke_ball: 15,
    great_ball: 5,
    ultra_ball: 2,
    master_ball: 1,
    heal_ball: 3,
    potion: 6,
    super_potion: 2,
    grass_block: 16,
    stone_block: 16,
    wood_block: 12,
  };
}

function loadSavedData(): SavedTrainerData | null {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SavedTrainerData;
    if (!Array.isArray(parsed.party) || parsed.party.length === 0) return null;
    return parsed;
  } catch {
    return null;
  }
}

export default function App() {
  const initialSave = useRef<SavedTrainerData | null>(loadSavedData());
  const [gameState, setGameState] = useState<'title' | 'playing' | 'paused'>('title');
  const [trainerName, setTrainerName] = useState(
    initialSave.current?.trainerName ?? 'Steve',
  );
  const [selectedStarter, setSelectedStarter] = useState<StarterSlug>('bulbasaur');
  const [party, setParty] = useState<PokemonInstance[]>(
    () => initialSave.current?.party ?? [createPokemonInstance('bulbasaur', 5)],
  );
  const [activePartyIndex, setActivePartyIndex] = useState(0);
  const [storageBox, setStorageBox] = useState<PokemonInstance[]>(
    () => initialSave.current?.storageBox ?? [],
  );
  const [bag, setBag] = useState<BagInventory>(
    () => initialSave.current?.bag ?? defaultBag(),
  );
  const [caughtSlugs, setCaughtSlugs] = useState<string[]>(
    () => initialSave.current?.caughtSlugs ?? ['bulbasaur'],
  );
  const [seenSlugs, setSeenSlugs] = useState<string[]>(
    () => initialSave.current?.seenSlugs ?? ['bulbasaur'],
  );

  const [selectedHotbar, setSelectedHotbar] = useState(0);
  const [muted, setMuted] = useState(false);
  const [antiAliasingMode, setAntiAliasingMode] = useState<AntiAliasingMode>('fxaa');
  const [supportsPostProcessing, setSupportsPostProcessing] = useState(false);
  const [pokedexOpen, setPokedexOpen] = useState(false);
  const [battle, setBattle] = useState<BattleState | null>(null);
  const [battlePopup, setBattlePopup] = useState<BattleHitPopup | null>(null);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);

  const [onlinePlayers, setOnlinePlayers] = useState<RemotePlayerState[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [pvpIncoming, setPvpIncoming] = useState<{
    fromId: string;
    fromName: string;
    pokemon: PokemonInstance;
  } | null>(null);

  const [hud, setHud] = useState<HudSnapshot>({
    x: 0,
    y: 13,
    z: 2,
    biomeLabel: 'Napfényes Rét',
    nearAltar: false,
    targetWild: null,
    targetPlayer: null,
    thirdPerson: true,
    pointerLocked: false,
    clockLabel: '10:00',
    timePhase: 'day',
    timePhaseLabel: 'Nappal',
    season: 'spring',
    seasonLabel: 'Tavasz',
    weather: 'clear',
    weatherLabel: 'Derült',
    dayCount: 1,
    autoCycle: true,
  });

  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<VoxelWorldEngine | null>(null);
  const netRef = useRef<MultiplayerClient | null>(null);
  const envRef = useRef<WorldEnvironmentState>({ ...DEFAULT_ENVIRONMENT });

  // Latest mutable refs for 3D engine callbacks
  const partyRef = useRef(party);
  partyRef.current = party;
  const activeIdxRef = useRef(activePartyIndex);
  activeIdxRef.current = activePartyIndex;
  const bagRef = useRef(bag);
  bagRef.current = bag;
  const hotbarRef = useRef(selectedHotbar);
  hotbarRef.current = selectedHotbar;
  const battleRef = useRef(battle);
  battleRef.current = battle;
  const gameStateRef = useRef(gameState);
  gameStateRef.current = gameState;
  const pvpMyMoveRef = useRef<number | null>(null);
  const playersMapRef = useRef<Map<string, RemotePlayerState>>(new Map());
  const wildListRef = useRef<WildSpawnEntity[]>([]);
  const networkVersionWarningShown = useRef(false);
  const battleTimersRef = useRef<number[]>([]);
  const playSeqRef = useRef<
    (
      initial: BattleState,
      finalState: BattleState,
      finalParty: PokemonInstance[],
      events: BattleTurnEvent[],
      onComplete?: () => void,
    ) => void
  >(() => {});

  const clearBattleTimers = useCallback(() => {
    for (const id of battleTimersRef.current) window.clearTimeout(id);
    battleTimersRef.current = [];
    setBattlePopup(null);
  }, []);

  const showToast = useCallback((msg: string) => {
    setStatusBanner(msg);
    window.setTimeout(() => {
      setStatusBanner((cur) => (cur === msg ? null : cur));
    }, 3200);
  }, []);

  const playBattleSequence = useCallback(
    (
      initial: BattleState,
      finalState: BattleState,
      finalParty: PokemonInstance[],
      events: BattleTurnEvent[],
      onComplete?: () => void,
    ) => {
      clearBattleTimers();
      const schedule = (ms: number, fn: () => void) => {
        const id = window.setTimeout(fn, ms);
        battleTimersRef.current.push(id);
      };

      setBattle({ ...initial, phase: 'animating', waitingForPvpMove: false });
      let cursorMs = 0;

      for (const ev of events) {
        if (ev.kind === 'attack') {
          const style =
            ev.moveType && ev.category
              ? getMoveVisualStyle(ev.moveType, ev.category)
              : { impactTimeMs: 360, durationMs: 760 };
          const startAt = cursorMs;
          const impactAt = startAt + style.impactTimeMs;

          schedule(startAt, () => {
            if (ev.moveType && ev.category) {
              engineRef.current?.playBattleMoveSequence({
                actor: ev.actor,
                moveType: ev.moveType,
                category: ev.category,
                statTargetSelf: ev.statTargetSelf,
                missed: ev.missed,
                effectiveness: ev.effectiveness,
                isCrit: ev.isCrit,
                faintedSide: ev.faintedSide,
              });
            }
            const headline = ev.logLines[0];
            if (headline) {
              setBattle((cur) =>
                cur ? { ...cur, logs: [...cur.logs, headline].slice(-8) } : cur,
              );
            }
          });

          schedule(impactAt, () => {
            soundEngine.playAttackHit(ev.missed ? 0.5 : (ev.effectiveness ?? 1));
            setParty((prev) =>
              prev.map((m, idx) =>
                idx === initial.playerPartyIndex ? { ...m, currentHp: ev.playerHpAfter } : m,
              ),
            );
            setBattle((cur) => {
              if (!cur) return cur;
              const extraLogs = ev.logLines.slice(1);
              return {
                ...cur,
                enemyPokemon: { ...cur.enemyPokemon, currentHp: ev.enemyHpAfter },
                logs: extraLogs.length > 0 ? [...cur.logs, ...extraLogs].slice(-8) : cur.logs,
              };
            });

            if (ev.missed) {
              setBattlePopup({
                side: ev.actor === 'player' ? 'enemy' : 'player',
                text: 'Mellément!',
                tone: 'miss',
              });
            } else if ((ev.damage ?? 0) > 0) {
              const eff = ev.effectiveness ?? 1;
              const tone: BattleHitPopup['tone'] = ev.isCrit
                ? 'crit'
                : eff >= 2
                  ? 'super'
                  : eff < 1
                    ? 'weak'
                    : 'hit';
              const suffix = `${ev.isCrit ? ' KRIT!' : ''}${eff >= 2 ? ' 2×' : eff < 1 ? ' ½×' : ''}`;
              setBattlePopup({
                side: ev.actor === 'player' ? 'enemy' : 'player',
                text: `-${ev.damage} HP${suffix}`,
                tone,
              });
            } else if (ev.category === 'status') {
              setBattlePopup({
                side: ev.statTargetSelf ? ev.actor : ev.actor === 'player' ? 'enemy' : 'player',
                text: ev.moveName ?? 'Állapot',
                tone: 'heal',
              });
            }
            schedule(650, () => setBattlePopup(null));
          });

          cursorMs += style.durationMs + (ev.faintedSide ? 760 : 140);
        } else if (ev.kind === 'ball_throw') {
          const shakes = ev.shakes ?? 0;
          const ballMs = 720 + Math.max(1, shakes) * 520 + 380;
          schedule(cursorMs, () => {
            engineRef.current?.playBattleCaptureSequence(
              ev.ball ?? 'poke_ball',
              shakes,
              Boolean(ev.caught),
            );
            if (ev.logLines[0]) {
              setBattle((cur) =>
                cur ? { ...cur, logs: [...cur.logs, ev.logLines[0]].slice(-8) } : cur,
              );
            }
          });
          schedule(cursorMs + ballMs - 200, () => {
            if (ev.caught) soundEngine.playCaptureSuccess();
            const rest = ev.logLines.slice(1);
            if (rest.length > 0) {
              setBattle((cur) =>
                cur ? { ...cur, logs: [...cur.logs, ...rest].slice(-8) } : cur,
              );
            }
          });
          cursorMs += ballMs + 140;
        } else if (ev.kind === 'status_tick') {
          schedule(cursorMs, () => {
            soundEngine.playAttackHit(0.7);
            setParty((prev) =>
              prev.map((m, idx) =>
                idx === initial.playerPartyIndex ? { ...m, currentHp: ev.playerHpAfter } : m,
              ),
            );
            setBattle((cur) =>
              cur
                ? {
                    ...cur,
                    enemyPokemon: { ...cur.enemyPokemon, currentHp: ev.enemyHpAfter },
                    logs: [...cur.logs, ...ev.logLines].slice(-8),
                  }
                : cur,
            );
          });
          cursorMs += 550;
        } else if (ev.kind === 'xp') {
          schedule(cursorMs, () => {
            setBattle((cur) =>
              cur ? { ...cur, logs: [...cur.logs, ...ev.logLines].slice(-8) } : cur,
            );
          });
          cursorMs += 300;
        }
      }

      const finalize = () => {
        setParty(finalParty);
        setActivePartyIndex(finalState.playerPartyIndex);
        setBattle(finalState);
        if (finalState.playerPartyIndex !== initial.playerPartyIndex) {
          const sub = finalParty[finalState.playerPartyIndex];
          if (sub) engineRef.current?.updateBattlePlayerPokemon(sub.speciesSlug, sub.shiny);
        }
        onComplete?.();
      };

      let waitedMs = 0;
      const waitFx = () => {
        if (!engineRef.current?.hasActiveBattleFx() || waitedMs >= 1600) {
          finalize();
        } else {
          waitedMs += 75;
          schedule(75, waitFx);
        }
      };
      schedule(cursorMs, waitFx);
    },
    [clearBattleTimers],
  );
  playSeqRef.current = playBattleSequence;

  // Sync body state attribute
  useEffect(() => {
    document.body.dataset.state = gameState;
    engineRef.current?.setGameState(gameState);
  }, [gameState]);

  // Persist trainer progress
  useEffect(() => {
    if (gameState === 'title' && !initialSave.current) return;
    const payload: SavedTrainerData = {
      trainerName,
      party,
      storageBox,
      bag,
      caughtSlugs,
      seenSlugs,
    };
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify(payload));
    } catch {
      // ignore storage quota
    }
  }, [trainerName, party, storageBox, bag, caughtSlugs, seenSlugs, gameState]);

  // Update 3D partner rig whenever active party Pokemon changes
  useEffect(() => {
    const active = party[activePartyIndex] ?? party[0];
    if (active) {
      engineRef.current?.setPartner(active.speciesSlug, active.shiny);
    }
  }, [party, activePartyIndex]);

  const healEntireParty = useCallback(() => {
    setParty((prev) =>
      prev.map((mon) => ({
        ...mon,
        currentHp: mon.maxHp,
        status: 'none',
        sleepTurns: 0,
        moves: mon.moves.map((m) => ({ ...m, pp: m.maxPp })),
      })),
    );
    soundEngine.playHeal();
    showToast('A csapatod teljesen felgyógyult!');
  }, [showToast]);

  const startWildBattle = useCallback(
    (wild: WildSpawnEntity) => {
      if (battleRef.current || wild.inBattleWith) return;
      const currentParty = partyRef.current;
      let startIdx = activeIdxRef.current;
      if (!currentParty[startIdx] || currentParty[startIdx].currentHp <= 0) {
        startIdx = currentParty.findIndex((m) => m.currentHp > 0);
      }
      if (startIdx === -1) {
        showToast('Nincs harcképes lényed! Gyógyulj a Kezdő Oltárnál.');
        return;
      }
      setActivePartyIndex(startIdx);
      const playerMon = currentParty[startIdx];
      const enemyMon = createPokemonInstance(wild.speciesSlug, wild.level, {
        shiny: wild.shiny,
      });
      const enemyName = SPECIES_MAP[wild.speciesSlug]?.name ?? wild.speciesSlug;

      setSeenSlugs((prev) =>
        prev.includes(wild.speciesSlug) ? prev : [...prev, wild.speciesSlug],
      );
      netRef.current?.send({ type: 'wild:startBattle', wildId: wild.id });
      engineRef.current?.enterBattleStage(
        playerMon.speciesSlug,
        playerMon.shiny,
        enemyMon.speciesSlug,
        enemyMon.shiny,
      );
      soundEngine.playBattleStart();

      setBattle({
        mode: 'wild',
        wildId: wild.id,
        turn: 1,
        phase: 'command',
        playerPartyIndex: startIdx,
        playerStages: { attack: 0, defence: 0, speed: 0 },
        enemyPokemon: enemyMon,
        enemyStages: { attack: 0, defence: 0, speed: 0 },
        logs: [`Egy vad ${enemyName} (Lv.${wild.level}) ugrott elő!`],
      });
    },
    [showToast],
  );

  const sendPvpChallenge = useCallback(
    (target: RemotePlayerState) => {
      const active = partyRef.current[activeIdxRef.current] ?? partyRef.current[0];
      if (!active || active.currentHp <= 0) {
        showToast('Előbb gyógyítsd meg a lényedet!');
        return;
      }
      netRef.current?.send({
        type: 'pvp:challenge',
        targetId: target.id,
        pokemon: active,
      });
      showToast(`PvP kihívás elküldve: ${target.name}`);
    },
    [showToast],
  );

  // Mount Three.js engine & WebSocket client once
  useEffect(() => {
    const mount = canvasMountRef.current;
    if (!mount) return;

    const net = new MultiplayerClient();
    netRef.current = net;

    const engine = new VoxelWorldEngine(mount, {
      onHudUpdate: (snap) => setHud(snap),
      onBlockBroken: (block) => {
        setBag((prev) => {
          const next = { ...prev };
          if (block === 1 || block === 2) next.grass_block += 1;
          else if (block === 3 || block === 8) next.stone_block += 1;
          else if (block === 6) next.wood_block += 1;
          else if (block === 11) {
            // Apricorn blossom harvest grants a bonus Poké Ball!
            next.poke_ball += 1;
          }
          return next;
        });
      },
      onBlockPlaceRequest: () => {
        const slot = HOTBAR_SLOTS[hotbarRef.current];
        if (!slot || slot.isBall) return null;
        const count = bagRef.current[slot.id];
        if (count <= 0) return null;
        setBag((prev) => ({ ...prev, [slot.id]: Math.max(0, prev[slot.id] - 1) }));
        const map: Record<string, BlockId> = {
          grass_block: 1,
          stone_block: 3,
          wood_block: 6,
        };
        return map[slot.id] ?? 1;
      },
      onBallThrowRequest: () => {
        const slot = HOTBAR_SLOTS[hotbarRef.current];
        if (!slot || !slot.isBall) return null;
        const ballId = slot.id as BallType;
        if ((bagRef.current[ballId] ?? 0) <= 0) return null;
        setBag((prev) => ({ ...prev, [ballId]: Math.max(0, prev[ballId] - 1) }));
        return ballId;
      },
      onWildInteract: (wild) => startWildBattle(wild),
      onPlayerInteract: (player) => sendPvpChallenge(player),
      onHealAltar: () => healEntireParty(),
      onPlayerMoveNet: (x, y, z, yaw, companion) => {
        const active = partyRef.current[activeIdxRef.current] ?? partyRef.current[0];
        net.send({
          type: 'player:move',
          x,
          y,
          z,
          yaw,
          activeSpecies: active?.speciesSlug ?? 'bulbasaur',
          activeShiny: active?.shiny ?? false,
          inBattle: Boolean(battleRef.current),
          companion,
        });
      },
      onSetBlockNet: (x, y, z, block) => {
        net.send({ type: 'world:setBlock', x, y, z, block });
      },
      onPauseRequest: () => {
        setGameState((s) => (s === 'playing' ? 'paused' : s === 'paused' ? 'playing' : s));
      },
      onEnvironmentSync: (env) => {
        envRef.current = env;
      },
      onAssetError: (message) => showToast(message),
    });
    engineRef.current = engine;
    setSupportsPostProcessing(engine.supportsPostProcessing());

    const unsub = net.subscribe((msg) => {
      switch (msg.type) {
        case 'world:init': {
          if (msg.protocolVersion !== 2 && !networkVersionWarningShown.current) {
            networkVersionWarningShown.current = true;
            showToast('Elavult multiplayer szerver fut. Indítsd újra a játékot a pontos pozíciószinkronhoz.');
          }
          engine.applyWorldInit(msg.seed, msg.blocks);
          if (msg.environment) {
            envRef.current = msg.environment;
            engine.setEnvironment(msg.environment);
          }
          playersMapRef.current.clear();
          for (const p of msg.players) playersMapRef.current.set(p.id, p);
          const allPlayers = Array.from(playersMapRef.current.values());
          setOnlinePlayers(allPlayers);
          engine.syncRemotePlayers(allPlayers, msg.playerId);
          wildListRef.current = msg.wildSpawns;
          engine.syncWildSpawns(msg.wildSpawns);
          setChatMessages(msg.chatHistory);
          break;
        }
        case 'world:environmentUpdated': {
          envRef.current = msg.environment;
          engine.setEnvironment(msg.environment);
          break;
        }
        case 'player:joined':
        case 'player:updated': {
          playersMapRef.current.set(msg.player.id, msg.player);
          const all = Array.from(playersMapRef.current.values());
          setOnlinePlayers(all);
          engine.syncRemotePlayers(all, net.playerId);
          break;
        }
        case 'player:left': {
          playersMapRef.current.delete(msg.playerId);
          const all = Array.from(playersMapRef.current.values());
          setOnlinePlayers(all);
          engine.syncRemotePlayers(all, net.playerId);
          break;
        }
        case 'world:blockUpdated': {
          engine.applyRemoteBlock(msg.x, msg.y, msg.z, msg.block);
          break;
        }
        case 'wild:sync': {
          wildListRef.current = msg.wildSpawns;
          engine.syncWildSpawns(msg.wildSpawns);
          break;
        }
        case 'wild:positions': {
          engine.syncWildPositions(msg.positions);
          break;
        }
        case 'wild:battleLocked': {
          wildListRef.current = wildListRef.current.map((w) =>
            w.id === msg.wildId ? { ...w, inBattleWith: msg.byPlayerId } : w,
          );
          engine.syncWildSpawns(wildListRef.current);
          break;
        }
        case 'wild:removed': {
          wildListRef.current = wildListRef.current.filter((w) => w.id !== msg.wildId);
          engine.syncWildSpawns(wildListRef.current);
          break;
        }
        case 'chat:message': {
          setChatMessages((prev) => [...prev.slice(-29), msg.message]);
          break;
        }
        case 'pvp:challenged': {
          setPvpIncoming({ fromId: msg.fromId, fromName: msg.fromName, pokemon: msg.pokemon });
          break;
        }
        case 'pvp:started': {
          const active = partyRef.current[activeIdxRef.current] ?? partyRef.current[0];
          if (!active) return;
          setPvpIncoming(null);
          engine.enterBattleStage(
            active.speciesSlug,
            active.shiny,
            msg.opponentPokemon.speciesSlug,
            msg.opponentPokemon.shiny,
          );
          soundEngine.playBattleStart();
          setBattle({
            mode: 'pvp',
            pvpOpponentId: msg.opponentId,
            pvpOpponentName: msg.opponentName,
            turn: 1,
            phase: 'command',
            playerPartyIndex: activeIdxRef.current,
            playerStages: { attack: 0, defence: 0, speed: 0 },
            enemyPokemon: msg.opponentPokemon,
            enemyStages: { attack: 0, defence: 0, speed: 0 },
            logs: [`PvP Párbaj indult ${msg.opponentName} ellen!`],
          });
          break;
        }
        case 'pvp:declined': {
          showToast(`${msg.byName} elutasította a kihívást.`);
          break;
        }
        case 'pvp:opponentAction': {
          const curBattle = battleRef.current;
          if (!curBattle || curBattle.mode !== 'pvp') return;
          const myMove = pvpMyMoveRef.current;
          if (myMove !== null) {
            pvpMyMoveRef.current = null;
            const { nextState, nextParty, events } = executeBattleTurn(
              { ...curBattle, waitingForPvpMove: false },
              partyRef.current,
              myMove,
              msg.moveIndex,
              () => msg.randomRoll,
              envRef.current.weather,
            );
            playSeqRef.current(curBattle, nextState, nextParty, events);
          } else {
            (curBattle as BattleState & { _pendingOppMove?: number })._pendingOppMove = msg.moveIndex;
          }
          break;
        }
      }
    });

    return () => {
      clearBattleTimers();
      unsub();
      net.dispose();
      engine.dispose();
    };
  }, [clearBattleTimers, healEntireParty, sendPvpChallenge, showToast, startWildBattle]);

  const handleStartGame = useCallback(
    (forceNew = false) => {
      let startParty = partyRef.current;
      let startBag = bagRef.current;
      let startCaught = caughtSlugs;
      let startSeen = seenSlugs;

      if (forceNew || !initialSave.current) {
        const starter = createPokemonInstance(selectedStarter, 5);
        startParty = [starter];
        startBag = defaultBag();
        startCaught = [selectedStarter];
        startSeen = [selectedStarter];
        setParty(startParty);
        setStorageBox([]);
        setBag(startBag);
        setCaughtSlugs(startCaught);
        setSeenSlugs(startSeen);
        setActivePartyIndex(0);
      }

      const active = startParty[0];
      const spawn = getSpawnPoint();
      const companionOffset = getCompanionOffset(0);
      const companion: PokemonWorldPose = {
        x: spawn.x + companionOffset.x,
        y: spawn.y,
        z: spawn.z + companionOffset.z,
        yaw: 0,
      };
      netRef.current?.connect({
        type: 'player:join',
        name: trainerName.trim() || 'Edző',
        color: '#dc2626',
        activeSpecies: active.speciesSlug,
        activeShiny: active.shiny,
        x: spawn.x,
        y: spawn.y,
        z: spawn.z,
        companion,
      });

      engineRef.current?.setPartner(active.speciesSlug, active.shiny);
      (document.activeElement as HTMLElement | null)?.blur?.();
      document.body.dataset.state = 'playing';
      setGameState('playing');
    },
    [caughtSlugs, seenSlugs, selectedStarter, trainerName],
  );

  // Support ?autostart=1 and Enter/Space on title screen + HUD hotkeys
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('autostart') === '1' && gameStateRef.current === 'title') {
      handleStartGame(false);
    }
  }, [handleStartGame]);

  useEffect(() => {
    const onGlobalKey = (e: KeyboardEvent) => {
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') {
        if (e.code === 'Enter' && gameStateRef.current === 'title') {
          e.preventDefault();
          handleStartGame(false);
        }
        return;
      }

      if (gameStateRef.current === 'title') {
        if (e.code === 'Enter' || e.code === 'Space') {
          e.preventDefault();
          handleStartGame(false);
        }
        return;
      }

      if (gameStateRef.current === 'playing' && !battleRef.current) {
        if (e.code === 'KeyX' && !e.repeat) {
          setPokedexOpen((o) => !o);
        } else if (e.code === 'KeyM' && !e.repeat) {
          soundEngine.muted = !soundEngine.muted;
          setMuted(soundEngine.muted);
        } else if (e.code.startsWith('Digit')) {
          const num = Number(e.code.replace('Digit', ''));
          if (num >= 1 && num <= HOTBAR_SLOTS.length) {
            setSelectedHotbar(num - 1);
          }
        }
      }
    };
    window.addEventListener('keydown', onGlobalKey);
    return () => window.removeEventListener('keydown', onGlobalKey);
  }, [handleStartGame]);

  const handleUseMove = (moveIndex: number) => {
    if (!battle || battle.phase !== 'command') return;
    if (battle.mode === 'pvp' && battle.pvpOpponentId) {
      const pendingOpp = (battle as BattleState & { _pendingOppMove?: number })._pendingOppMove;
      netRef.current?.send({
        type: 'pvp:action',
        opponentId: battle.pvpOpponentId,
        moveIndex,
      });
      if (pendingOpp !== undefined) {
        const { nextState, nextParty, events } = executeBattleTurn(
          { ...battle, waitingForPvpMove: false },
          party,
          moveIndex,
          pendingOpp,
          () => 0.92,
          envRef.current.weather,
        );
        playBattleSequence(battle, nextState, nextParty, events);
      } else {
        pvpMyMoveRef.current = moveIndex;
        setBattle({ ...battle, waitingForPvpMove: true });
      }
      return;
    }

    const { nextState, nextParty, events } = executeBattleTurn(
      battle,
      party,
      moveIndex,
      undefined,
      Math.random,
      envRef.current.weather,
    );
    playBattleSequence(battle, nextState, nextParty, events);
  };

  const handleThrowBall = (ball: BallType) => {
    if (!battle || battle.phase !== 'command' || battle.mode !== 'wild' || (bag[ball] ?? 0) <= 0) return;
    setBag((prev) => ({ ...prev, [ball]: Math.max(0, prev[ball] - 1) }));
    soundEngine.playBallThrow();

    const res = executeThrowBallTurn(battle, party, ball, Math.random, envRef.current.weather);
    playBattleSequence(battle, res.nextState, res.nextParty, res.events, () => {
      if (res.caughtPokemon) {
        const caught = res.caughtPokemon;
        setCaughtSlugs((prev) =>
          prev.includes(caught.speciesSlug) ? prev : [...prev, caught.speciesSlug],
        );
        if (res.nextParty.length < 6) {
          setParty((prev) => [...prev, caught]);
          showToast(`${SPECIES_MAP[caught.speciesSlug]?.name ?? caught.speciesSlug} bekerült a csapatodba!`);
        } else {
          setStorageBox((prev) => [...prev, caught]);
          showToast(`${SPECIES_MAP[caught.speciesSlug]?.name ?? caught.speciesSlug} a PC Dobozba került!`);
        }
      }
    });
  };

  const handleUsePotion = (kind: 'potion' | 'super_potion') => {
    if (!battle || battle.phase !== 'command' || bag[kind] <= 0) return;
    const healAmt = kind === 'super_potion' ? 60 : 25;
    setBag((prev) => ({ ...prev, [kind]: Math.max(0, prev[kind] - 1) }));
    const nextParty = structuredClone(party);
    const mon = nextParty[battle.playerPartyIndex];
    mon.currentHp = Math.min(mon.maxHp, mon.currentHp + healAmt);
    setParty(nextParty);
    soundEngine.playHeal();
    setBattlePopup({ side: 'player', text: `+${healAmt} HP`, tone: 'heal' });
    window.setTimeout(() => setBattlePopup(null), 700);
    setBattle({
      ...battle,
      logs: [...battle.logs, `${SPECIES_MAP[mon.speciesSlug]?.name} +${healAmt} HP-t gyógyult!`].slice(-8),
    });
  };

  const handleSwitchInBattle = (partyIdx: number) => {
    if (!battle || battle.phase !== 'command' || partyIdx === battle.playerPartyIndex) return;
    const nextMon = party[partyIdx];
    if (!nextMon || nextMon.currentHp <= 0) return;
    engineRef.current?.updateBattlePlayerPokemon(nextMon.speciesSlug, nextMon.shiny);
    setActivePartyIndex(partyIdx);
    setBattle({
      ...battle,
      playerPartyIndex: partyIdx,
      playerStages: { attack: 0, defence: 0, speed: 0 },
      logs: [...battle.logs, `Csere: Hajrá, ${SPECIES_MAP[nextMon.speciesSlug]?.name}!`].slice(-8),
    });
  };

  const handleFlee = () => {
    if (!battle) return;
    clearBattleTimers();
    if (battle.wildId) {
      netRef.current?.send({
        type: 'wild:endBattle',
        wildId: battle.wildId,
        capturedOrDefeated: false,
      });
    }
    engineRef.current?.exitBattleStage();
    setBattle(null);
  };

  const handleCloseFinishedBattle = () => {
    if (!battle) return;
    clearBattleTimers();
    if (battle.wildId) {
      netRef.current?.send({
        type: 'wild:endBattle',
        wildId: battle.wildId,
        capturedOrDefeated: battle.phase === 'victory' || battle.phase === 'captured',
      });
    }
    if (battle.phase === 'defeat') {
      engineRef.current?.teleportToSpawn();
      healEntireParty();
    }
    engineRef.current?.exitBattleStage();
    setBattle(null);
  };

  const handleTriggerInteract = () => {
    if (hud.targetWild) {
      startWildBattle(hud.targetWild);
    } else if (hud.targetPlayer) {
      sendPvpChallenge(hud.targetPlayer);
    } else if (hud.nearAltar) {
      healEntireParty();
    }
  };

  const handleUpdateEnvironment = useCallback((patch: Partial<WorldEnvironmentState>) => {
    const next: WorldEnvironmentState = {
      ...(engineRef.current?.getEnvironment() ?? envRef.current),
      ...patch,
    };
    envRef.current = next;
    engineRef.current?.setEnvironment(next);
    netRef.current?.send({ type: 'world:setEnvironment', environment: next });
  }, []);

  return (
    <div className="relative w-full h-full overflow-hidden bg-sky-300">
      {/* Isolated WebGL Viewport Container */}
      <div
        ref={canvasMountRef}
        data-testid="world-canvas"
        className="fixed inset-0 w-full h-full"
      />

      {gameState === 'title' && (
        <TitleScreen
          trainerName={trainerName}
          onTrainerNameChange={setTrainerName}
          selectedStarter={selectedStarter}
          onSelectStarter={setSelectedStarter}
          hasSavedProgress={Boolean(initialSave.current)}
          onStart={handleStartGame}
        />
      )}

      {gameState === 'playing' && !battle && (
        <GameHud
          hud={hud}
          party={party}
          activePartyIndex={activePartyIndex}
          onSelectPartyIndex={setActivePartyIndex}
          bag={bag}
          selectedHotbar={selectedHotbar}
          onSelectHotbar={setSelectedHotbar}
          onlinePlayers={onlinePlayers}
          chatMessages={chatMessages}
          onSendChat={(text) => netRef.current?.send({ type: 'chat:send', text })}
          onChallengePlayer={sendPvpChallenge}
          muted={muted}
          onToggleMute={() => {
            soundEngine.muted = !soundEngine.muted;
            setMuted(soundEngine.muted);
          }}
          onToggleCamera={() => engineRef.current?.toggleCameraView()}
          onOpenPokedex={() => setPokedexOpen(true)}
          onPause={() => setGameState('paused')}
          onTriggerInteract={handleTriggerInteract}
          onUpdateEnvironment={handleUpdateEnvironment}
          statusBanner={statusBanner}
        />
      )}

      {gameState === 'playing' && battle && (
        <BattleOverlay
          battle={battle}
          party={party}
          bag={bag}
          hitPopup={battlePopup}
          onUseMove={handleUseMove}
          onThrowBall={handleThrowBall}
          onUsePotion={handleUsePotion}
          onSwitchPokemon={handleSwitchInBattle}
          onFlee={handleFlee}
          onCloseAfterEnd={handleCloseFinishedBattle}
        />
      )}

      {gameState === 'playing' && pokedexOpen && (
        <PokedexModal
          caughtSlugs={caughtSlugs}
          seenSlugs={seenSlugs}
          party={party}
          storageBox={storageBox}
          nearAltar={hud.nearAltar}
          onHealAll={healEntireParty}
          onSwapWithBox={(pIdx, bIdx) => {
            const pMon = party[pIdx];
            const bMon = storageBox[bIdx];
            if (!pMon || !bMon) return;
            setParty((prev) => prev.map((m, i) => (i === pIdx ? bMon : m)));
            setStorageBox((prev) => prev.map((m, i) => (i === bIdx ? pMon : m)));
          }}
          onMoveBoxToParty={(bIdx) => {
            if (party.length >= 6) return;
            const bMon = storageBox[bIdx];
            if (!bMon) return;
            setParty((prev) => [...prev, bMon]);
            setStorageBox((prev) => prev.filter((_, i) => i !== bIdx));
          }}
          onClose={() => setPokedexOpen(false)}
        />
      )}

      {pvpIncoming && !battle && (
        <div className="fixed top-20 left-1/2 -translate-x-1/2 z-30 bg-slate-950 border border-amber-400 rounded-2xl p-4 shadow-2xl flex items-center gap-4">
          <div className="text-sm text-white">
            <span className="font-bold text-amber-300">{pvpIncoming.fromName}</span> PvP párbajra hívott!
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                const active = party[activePartyIndex] ?? party[0];
                netRef.current?.send({
                  type: 'pvp:accept',
                  challengerId: pvpIncoming.fromId,
                  pokemon: active,
                });
              }}
              className="px-3 py-1.5 rounded-lg bg-emerald-500 text-slate-950 text-xs font-bold cursor-pointer"
            >
              Elfogadás
            </button>
            <button
              type="button"
              onClick={() => {
                netRef.current?.send({
                  type: 'pvp:decline',
                  challengerId: pvpIncoming.fromId,
                });
                setPvpIncoming(null);
              }}
              className="px-3 py-1.5 rounded-lg bg-slate-800 text-slate-200 text-xs cursor-pointer"
            >
              Elutasítás
            </button>
          </div>
        </div>
      )}

      {gameState === 'paused' && (
        <PauseModal
          antiAliasingMode={antiAliasingMode}
          supportsPostProcessing={supportsPostProcessing}
          onResume={() => setGameState('playing')}
          onSetAntiAliasingMode={(mode) => {
            engineRef.current?.setAntiAliasingMode(mode);
            setAntiAliasingMode(mode);
          }}
          onTeleportSpawn={() => {
            engineRef.current?.teleportToSpawn();
            setGameState('playing');
          }}
          onReturnTitle={() => {
            netRef.current?.dispose();
            setGameState('title');
          }}
        />
      )}
    </div>
  );
}
