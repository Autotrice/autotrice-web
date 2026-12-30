import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useStore } from 'react-redux';

import { games } from '@autotrice/data';
import { ZoneName, isBuiltinZone, type GameCommands } from '@autotrice/sockatrice';
import type { MoveCardParams } from '@autotrice/sockatrice/generated';
import { usePreference } from '@app/hooks';
import { lookupCard } from '@app/services';
import { useAppSelector, type RootState } from '@app/store';

import { isSpellFace } from '../context-menus/CardContextMenu/castFaces';
import { hasMorphOrDisguise } from '../context-menus/CardContextMenu/handCardMenu.actions';
import { useManaCommands } from './GameBoardCell/useManaCommands';
import { useIncrementCounterFor } from './GameBoardCell/usePlayerCounterCommands';
import CastManaDialog, { castManaPreviewParamsKey, type CastManaPreviewParams } from './PlayerBoard/CastManaDialog';
import PayCostDialog, { CastRefusedPanel, type PayCostError } from './PlayerBoard/PayCostDialog';
import { planHasX } from './PlayerBoard/usePayCost';
import {
  EMPTY_MANA_POOL,
  MANA_POOL_KEYS,
  extractCastableCosts,
  planManaPayment,
  type CastableFaceCost,
  type ManaPool,
  type ManaPoolKey,
} from './PlayerBoard/manaPayment';
import { useCardSupportQuery } from './GameBoardCell/useCardSupportCommands';
import {
  altCostManaFromAdvertised,
  fetchAdvertisedAltCosts,
  hasActiveKickerChoice,
  initialKickerChoice,
  kickerManaCostsFromText,
  kickerOptionsFromText,
  kickerParams,
  withAdvertisedAltCost,
  offersKickerChoice,
  type KickerChoice,
  type KickerManaCosts,
  type KickerOptions,
} from './PlayerBoard/kickerOptions';
import { seatCardMetaFromLookup, type SeatCardMeta } from './PlayerBoard/useSeatCardMetadata';
import { PayCostColorsContext, manaColorsThatHelp } from './RadialMenu/lands/payCostColors';
import { parseManaCostPips } from './SeatCard/manaIndicators';
import { clearAutoTapPreview, setAutoTapPreview } from './autoTapPreviewHighlight';

const MANA_KEY_BY_WIRE: Readonly<Record<string, ManaPoolKey>> = {
  w: 'W',
  u: 'U',
  b: 'B',
  r: 'R',
  g: 'G',
  x: 'C',
};

const COMMANDER_TAX_PREFIX = 'Tax: ';

interface PlayerCounterSnapshot {
  pool: ManaPool;
  manaCounterIds: Partial<Record<ManaPoolKey, number>>;
  lifeCounter?: { id: number; value: number };
  commanderTaxByCardLower: Map<string, number>;
  commanderTaxIdByCardLower: Map<string, number>;
}

function readCounterSnapshot(
  countersMap: Record<number, { id: number; name: string; count: number }> | undefined,
): PlayerCounterSnapshot {
  const pool: ManaPool = { ...EMPTY_MANA_POOL };
  const manaCounterIds: Partial<Record<ManaPoolKey, number>> = {};
  const commanderTaxByCardLower = new Map<string, number>();
  const commanderTaxIdByCardLower = new Map<string, number>();
  let lifeCounter: { id: number; value: number } | undefined;

  for (const c of Object.values(countersMap ?? {})) {
    const trimmed = c.name.trim();
    const lower = trimmed.toLowerCase();
    if (lower === 'life') {
      lifeCounter = { id: c.id, value: c.count };
      continue;
    }
    const manaKey = MANA_KEY_BY_WIRE[lower];
    if (manaKey) {
      pool[manaKey] = Math.max(0, c.count);
      manaCounterIds[manaKey] = c.id;
      continue;
    }
    if (trimmed.startsWith(COMMANDER_TAX_PREFIX)) {
      const target = trimmed.slice(COMMANDER_TAX_PREFIX.length).trim().toLowerCase();
      if (target) {
        commanderTaxByCardLower.set(target, Math.max(0, c.count));
        commanderTaxIdByCardLower.set(target, c.id);
      }
    }
  }

  return { pool, manaCounterIds, lifeCounter, commanderTaxByCardLower, commanderTaxIdByCardLower };
}

/**
 * The reason of the newest CAST_RESTRICTED notice about this cast that came in after @p since (the last log line
 * before the cast), or null when none did. The server posts it under the caster's id (the player whose stack the spell
 * is on, whoever owns the zone it came from) when the move to the stack breaks a CantBeCast static, and when it refuses
 * the automated payment for a cast restriction or for timing; always before the command's answer, so the answer's
 * callback can read it. A notice that names a card id must name this spell (on the stack, or where it came from);
 * one without falls back to the card name. Every notice about this cast goes into @p claimed, so the fallback for
 * casts the gate never saw leaves them alone.
 */
export function findCastRestriction(
  state: RootState,
  gameId: number,
  cast: { casterId: number; cardName: string; cardIds: readonly number[] },
  since: unknown,
  claimed?: WeakSet<object>,
): string | null {
  const messages = games.Selectors.getMessages(state, gameId);
  let newest: string | null = null;
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i];
    if (message === since) {
      break;
    }
    const descriptor = message.descriptor;
    if (message.playerId !== cast.casterId || descriptor?.kind !== 'castRestricted') {
      continue;
    }
    const { cardId, cardName, reason } = descriptor.params;
    const matches = cardId != null && cardId >= 0 ? cast.cardIds.includes(cardId) : cardName === cast.cardName;
    if (matches) {
      claimed?.add(message);
      newest ??= reason;
      if (!claimed) {
        break;
      }
    }
  }
  return newest;
}

/**
 * How long a CAST_RESTRICTED notice about the local player's own cast waits for the gate to claim it before the
 * fallback shows it. The server posts the notice just before the command's answer, so the gate claims a cast it
 * watches well within this.
 */
export const CAST_REFUSAL_FALLBACK_MS = 500;

/** The last log line now: a later CAST_RESTRICTED notice is about what is sent next. */
function lastMessage(state: RootState, gameId: number): unknown {
  const messages = games.Selectors.getMessages(state, gameId);
  return messages[messages.length - 1];
}

function toWireMana(pool: ManaPool): GameCommands.PayCostPlan['pool'] {
  return { w: pool.W, u: pool.U, b: pool.B, r: pool.R, g: pool.G, c: pool.C };
}

function fromWireMana(pool: GameCommands.PayCostPlan['spend']): ManaPool {
  return { W: pool.w, U: pool.u, B: pool.b, R: pool.r, G: pool.g, C: pool.c };
}

export interface MoveCommitCallbacks {
  onSuccess?: () => void;
  onError?: () => void;
}

/**
 * The face a multi-face card is played as when the cast dialog picked it. `asLand` plays it as the turn's land:
 * onto the battlefield, never the stack, with no cost.
 */
export interface FacePlay {
  activeFace: string;
  asLand: boolean;
  /** An instant or sorcery face: a play aimed at the battlefield goes onto the stack instead. */
  asSpell?: boolean;
}

export type GateCommitFn = (callbacks?: MoveCommitCallbacks, play?: FacePlay) => void;

export interface GateCardPlayArgs {
  startPlayerId: number;
  startZone: string;
  targetZone?: string;
  cardId: number;
  cardName: string;
  faceDown?: boolean;
  /** The face the move already names (Command_MoveCard active_face): only that face is priced. */
  activeFace?: string;
}

export interface ManaCastGate {
  /** Intercept a MoveCardParams if it represents a local player cast in an automated game. */
  gateMove(params: MoveCardParams, commit: GateCommitFn): void;
  /** Direct entry point for non-useMoveCard cast paths (e.g. playAndCreateArrow). */
  gateCardPlay(args: GateCardPlayArgs, commit: GateCommitFn): void;
  /** Feed hydrated card metadata from local PlayerSeat so common casts resolve synchronously. */
  registerCardMeta(metaByName: ReadonlyMap<string, SeatCardMeta>): void;
}

interface PendingCast {
  playerId: number;
  startZone: string;
  targetZone?: string;
  cardId: number;
  cardName: string;
  faces: readonly CastableFaceCost[];
  /** Labels of the faces that are instants or sorceries: those are always cast onto the stack. */
  spellFaces?: readonly string[];
  commanderTax: number;
  faceDown?: boolean;
  kickerOptions?: KickerOptions | null;
  kickerManaCosts?: KickerManaCosts;
  commit: GateCommitFn;
}

interface ServerPayCostOffer {
  playerId: number;
  cardId: number;
  cardName: string;
  plan: GameCommands.PayCostPlan | null;
  error: PayCostError | null;
  kickerOptions: KickerOptions | null;
  kickerChoice: KickerChoice;
  /** The cost has X (sticky once seen); `x` is the caster's choice, null until made. */
  hasX?: boolean;
  x?: number | null;
  altCostRefused?: boolean;
  /** Where the spell was cast from: a payment the rules refuse sends it back there. */
  startZone?: string;
  /** The commander tax before the cast, so a spell sent back to the command zone takes back what the cast added. */
  commanderTaxBefore?: number;
}

/**
 * A cast the server says the rules forbid (a CAST_RESTRICTED notice about it): nothing was paid. The caster picks
 * whether the spell goes back where it was cast from or stays on the stack (manual play always works).
 */
export interface CastRefusal {
  playerId: number;
  stackCardId: number;
  startZone?: string;
  cardName: string;
  reason: string;
  commanderTaxBefore?: number;
  /**
   * A refusal the gate did not watch the cast for (a card it could not look up, a multi-card move, ...): where the
   * spell came from is unknown, so the caster only learns why and moves it back by hand if need be.
   */
  unwatched?: boolean;
}

export interface ManaCastGateController {
  gameId: number | undefined;
  gate: ManaCastGate;
  pending: PendingCast | null;
  serverPayCost: ServerPayCostOffer | null;
  serverPreviewInFlight: boolean;
  confirmPayment: (
    spend: ManaPool,
    life: number,
    face?: CastableFaceCost,
    kickerChoice?: KickerChoice,
    needsServerPay?: boolean,
    x?: number | null,
  ) => void;
  autoTapAndCast: (
    autoTap: GameCommands.PayCostAutoTapPlan,
    face?: CastableFaceCost,
    kickerChoice?: KickerChoice,
    x?: number | null,
  ) => void;
  castFree: (face?: CastableFaceCost) => void;
  playLand: (face: CastableFaceCost) => void;
  cancel: () => void;
  confirmServerPayCost: (payment: GameCommands.PayCostPlan['pool'], life: number, force?: boolean) => void;
  confirmServerAutoTap: (autoTap: GameCommands.PayCostAutoTapPlan) => void;
  serverExcludedSourceIds: readonly number[];
  toggleServerExcludeSource: (cardId: number) => void;
  clearServerExcludedSources: () => void;
  chooseServerKicker: (choice: KickerChoice) => void;
  chooseServerPayCostX: (x: number) => void;
  refreshServerPayCost: () => void;
  dismissServerPayCost: () => void;
  castRefusal: CastRefusal | null;
  returnRefusedCast: () => void;
  keepRefusedCast: () => void;
  manaCommands: ReturnType<typeof useManaCommands>;
}

const ManaCastGateContext = createContext<ManaCastGate | null>(null);

export function useManaCastGate(): ManaCastGate | null {
  return useContext(ManaCastGateContext);
}

function isCastSourceZone(zoneName: string): boolean {
  return zoneName === ZoneName.HAND || !isBuiltinZone(zoneName);
}

/** True when the picked face is an instant or sorcery and the play was aimed at the battlefield. */
function castsAsSpell(pending: PendingCast, face: CastableFaceCost | undefined): boolean {
  return !!face && !pending.faceDown && pending.targetZone === ZoneName.TABLE && !!pending.spellFaces?.includes(face.label);
}

function isCastTargetZone(zoneName: string): boolean {
  return zoneName === ZoneName.STACK || zoneName === ZoneName.TABLE;
}

function findMovedStackCardId(
  stackZone: {
    order: readonly number[];
    byId: Record<number, { name?: string; destroyOnZoneChange?: boolean; abilityToken?: boolean }>;
  } | undefined,
  existingIds: ReadonlySet<number>,
  sourceCardId: number,
  cardName: string,
): number | null {
  if (!stackZone) {
    return null;
  }
  const isCastSpell = (
    card: { name?: string; destroyOnZoneChange?: boolean; abilityToken?: boolean } | undefined,
  ) => card?.name === cardName && !card.abilityToken && !card.destroyOnZoneChange;
  // Prefer the newest non-token spell on stack not present before the move (Servatrice assigns a fresh id on
  // HAND -> STACK, and a self SpellCast trigger such as Genesis Hydra places a same-named ability/trigger token
  // above the spell on the stack in the same Command_MoveCard).
  for (let i = stackZone.order.length - 1; i >= 0; i--) {
    const id = stackZone.order[i];
    if (!existingIds.has(id) && isCastSpell(stackZone.byId[id])) {
      return id;
    }
  }
  if (isCastSpell(stackZone.byId[sourceCardId])) {
    return sourceCardId;
  }
  return null;
}

export function useManaCastGateController({
  gameId,
  readOnly = false,
}: {
  gameId: number | undefined;
  readOnly?: boolean;
}): ManaCastGateController {
  const manaCommands = useManaCommands(gameId);
  const incrementCounter = useIncrementCounterFor(gameId);
  // Off, a cast or activation never pays its cost behind the player's back: it opens the cost dialog instead.
  const payCostsAutomatically = usePreference('payCostsAutomatically');
  const store = useStore<RootState>();
  const [pending, setPending] = useState<PendingCast | null>(null);
  const [serverPayCost, setServerPayCost] = useState<ServerPayCostOffer | null>(null);
  const [serverExcludedSourceIds, setServerExcludedSourceIds] = useState<readonly number[]>([]);
  const [serverPreviewInFlight, setServerPreviewInFlight] = useState(false);
  const serverPreviewSeqRef = useRef(0);
  // Refusals queue up: a second one waits until the first is answered.
  const [castRefusals, setCastRefusals] = useState<readonly CastRefusal[]>([]);
  const castRefusal = castRefusals[0] ?? null;
  const metaCacheRef = useRef<Map<string, SeatCardMeta>>(new Map());
  const queryCardSupport = useCardSupportQuery();
  const inFlightRef = useRef<Set<number>>(new Set());
  const mountedRef = useRef(true);
  // CAST_RESTRICTED notices a watched cast already answered, and the stack cards a refusal was offered for.
  const claimedNoticesRef = useRef(new WeakSet<object>());
  const offeredStackIdsRef = useRef(new Set<number>());

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Reset pending prompts if switching games or entering read-only mode.
  useEffect(() => {
    serverPreviewSeqRef.current += 1;
    setServerPreviewInFlight(false);
    setPending(null);
    setServerPayCost(null);
    setServerExcludedSourceIds([]);
    setCastRefusals([]);
    offeredStackIdsRef.current = new Set();
  }, [gameId, readOnly]);

  const serverPayCardId = serverPayCost?.cardId;
  useEffect(() => {
    setServerExcludedSourceIds([]);
  }, [serverPayCardId]);

  const deductResources = useCallback(
    (playerId: number, spend: ManaPool, life: number) => {
      if (gameId == null || !incrementCounter) {
        return;
      }
      const countersMap = games.Selectors.getPlayer(store.getState(), gameId, playerId)?.counters;
      const snapshot = readCounterSnapshot(countersMap);

      for (const key of MANA_POOL_KEYS) {
        const amount = spend[key];
        const counterId = snapshot.manaCounterIds[key];
        if (amount > 0 && counterId != null) {
          incrementCounter(playerId, counterId, -amount);
        }
      }

      if (life > 0 && snapshot.lifeCounter) {
        incrementCounter(playerId, snapshot.lifeCounter.id, -life);
      }
    },
    [gameId, store, incrementCounter],
  );

  const commanderTaxOf = useCallback(
    (playerId: number, cardName: string): number | undefined => {
      if (gameId == null) {
        return undefined;
      }
      const countersMap = games.Selectors.getPlayer(store.getState(), gameId, playerId)?.counters;
      return readCounterSnapshot(countersMap).commanderTaxByCardLower.get(cardName.trim().toLowerCase());
    },
    [gameId, store],
  );

  /** A cast the server refused with a CAST_RESTRICTED notice (autotrice#2106): pay nothing, say why, let the caster pick. */
  const offerCastRefusal = useCallback((refusal: CastRefusal) => {
    offeredStackIdsRef.current.add(refusal.stackCardId);
    setServerPayCost((prev) => (prev && prev.cardId === refusal.stackCardId ? null : prev));
    setCastRefusals((prev) => [...prev.filter((r) => r.stackCardId !== refusal.stackCardId), refusal]);
  }, []);

  /**
   * Send the refused spell back where it was cast from, as a cancelled cast. A commander's tax goes back down once the
   * move succeeded; a spell that already left the stack (countered, resolved) is left alone.
   */
  const returnRefusedCast = useCallback(() => {
    const refusal = castRefusal;
    setCastRefusals((prev) => prev.slice(1));
    if (gameId == null || !manaCommands || refusal == null) {
      return;
    }
    const { playerId, stackCardId, startZone, cardName, commanderTaxBefore } = refusal;
    const stackNow = games.Selectors.getZone(store.getState(), gameId, playerId, ZoneName.STACK);
    if (!stackNow?.byId[stackCardId]) {
      return;
    }
    const targetZone = startZone ?? ZoneName.HAND;
    const lowerTax = () => {
      if (!mountedRef.current || isBuiltinZone(targetZone) || commanderTaxBefore == null || !incrementCounter) {
        return;
      }
      // Casting from the command zone raised the tax (server: COMMANDER_TAX_PER_CAST); the cast did not happen.
      const countersMap = games.Selectors.getPlayer(store.getState(), gameId, playerId)?.counters;
      const snapshot = readCounterSnapshot(countersMap);
      const lower = cardName.trim().toLowerCase();
      const taxId = snapshot.commanderTaxIdByCardLower.get(lower);
      const raised = (snapshot.commanderTaxByCardLower.get(lower) ?? 0) - commanderTaxBefore;
      if (taxId != null && raised > 0) {
        incrementCounter(playerId, taxId, -raised);
      }
    };
    manaCommands.returnRefusedCast({
      startPlayerId: playerId,
      startZone: ZoneName.STACK,
      cardsToMove: { card: [{ cardId: stackCardId }] },
      targetPlayerId: playerId,
      targetZone,
      // A cast from the top of the library goes back on top.
      x: targetZone === ZoneName.DECK ? 0 : -1,
      y: 0,
      isReversed: false,
    } as MoveCardParams, lowerTax);
  }, [castRefusal, gameId, manaCommands, store, incrementCounter]);

  const keepRefusedCast = useCallback(() => {
    setCastRefusals((prev) => prev.slice(1));
  }, []);

  // Fallback (autotrice#2106): a CAST_RESTRICTED notice about the local player's own cast that no watched cast claimed
  // (the cast went around the gate) still opens the refusal panel instead of leaving only a log line. Notices already
  // in the log when this starts are history and stay there.
  useEffect(() => {
    if (gameId == null || readOnly) {
      return undefined;
    }
    const seen = new WeakSet<object>();
    let lastMessages = games.Selectors.getMessages(store.getState(), gameId);
    for (const message of lastMessages) {
      seen.add(message);
    }
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const offerUnclaimed = (message: (typeof lastMessages)[number]) => {
      const descriptor = message.descriptor;
      if (!mountedRef.current || claimedNoticesRef.current.has(message) || descriptor?.kind !== 'castRestricted') {
        return;
      }
      const state = store.getState();
      const playerId = games.Selectors.getLocalPlayerId(state, gameId);
      if (playerId == null || message.playerId !== playerId) {
        return;
      }
      const { cardId, cardName, reason } = descriptor.params;
      const hasCardId = cardId != null && cardId >= 0;
      if (hasCardId) {
        // Only a spell still on the caster's stack; a face-down cast is never refused over a notice.
        const card = games.Selectors.getZone(state, gameId, playerId, ZoneName.STACK)?.byId[cardId];
        if (!card || card.faceDown || offeredStackIdsRef.current.has(cardId)) {
          return;
        }
      }
      offerCastRefusal({ playerId, stackCardId: hasCardId ? cardId : -1, cardName, reason, unwatched: true });
    };
    const unsubscribe = store.subscribe(() => {
      const messages = games.Selectors.getMessages(store.getState(), gameId);
      if (messages === lastMessages) {
        return;
      }
      lastMessages = messages;
      for (let i = messages.length - 1; i >= 0 && !seen.has(messages[i]); i--) {
        const message = messages[i];
        seen.add(message);
        if (message.descriptor?.kind !== 'castRestricted') {
          continue;
        }
        const timer = setTimeout(() => {
          timers.delete(timer);
          offerUnclaimed(message);
        }, CAST_REFUSAL_FALLBACK_MS);
        timers.add(timer);
      }
    });
    return () => {
      unsubscribe();
      timers.forEach(clearTimeout);
    };
  }, [gameId, readOnly, store, offerCastRefusal]);

  /**
   * Commit a cast that pays nothing (a zero-cost spell, or "cast without paying"): a CAST_RESTRICTED notice the move
   * posts still sends the spell back (autotrice#2106).
   */
  const commitWatchingRestriction = useCallback(
    (args: {
      playerId: number;
      cardId: number;
      cardName: string;
      startZone?: string;
      targetZone?: string;
      commit: GateCommitFn;
      play?: FacePlay;
    }) => {
      const { playerId, cardId, cardName, startZone, targetZone, commit, play } = args;
      if (gameId == null || targetZone !== ZoneName.STACK) {
        commit(undefined, play);
        return;
      }
      const stackBefore = games.Selectors.getZone(store.getState(), gameId, playerId, ZoneName.STACK);
      const existingStackIds = new Set<number>(stackBefore?.order ?? []);
      const lastMessageBefore = lastMessage(store.getState(), gameId);
      const commanderTaxBefore = commanderTaxOf(playerId, cardName);
      commit({
        onSuccess: () => {
          if (!mountedRef.current) {
            return;
          }
          const stackNow = games.Selectors.getZone(store.getState(), gameId, playerId, ZoneName.STACK);
          const stackCardId = findMovedStackCardId(stackNow, existingStackIds, cardId, cardName);
          if (stackCardId == null) {
            return;
          }
          const why = findCastRestriction(
            store.getState(),
            gameId,
            { casterId: playerId, cardName, cardIds: [stackCardId, cardId] },
            lastMessageBefore,
            claimedNoticesRef.current,
          );
          if (why != null) {
            offerCastRefusal({ playerId, stackCardId, startZone, cardName, reason: why, commanderTaxBefore });
          }
        },
      }, play);
    },
    [gameId, store, commanderTaxOf, offerCastRefusal],
  );

  /**
   * Execute a cast move and pay its cost:
   * - When casting to `ZoneName.STACK` with `manaCommands` available, commits the move first and then
   *   delegates payment to the server via `Command_PayCost` so mana/life deduction integrates with
   *   `Command_UndoMana` as one atomic unit and respects server-detected cost modifiers
   *   (`ReduceCost` / `RaiseCost` / `SetCost`).
   * - Falls back to client `incCounter` deduction when the server doesn't support `Command_PayCost`
   *   or when casting directly onto `ZoneName.TABLE` (`playToStack: false`).
   */
  const commitWithPayment = useCallback(
    (args: {
      playerId: number;
      cardId: number;
      cardName: string;
      /** Where the card is cast from: a cast the rules forbid goes back there. */
      startZone?: string;
      targetZone?: string;
      commit: GateCommitFn;
      mode: 'auto' | 'chosen';
      spend: ManaPool;
      life: number;
      sources?: GameCommands.PayCostParams['sources'];
      play?: FacePlay;
      faceDown?: boolean;
      kickerOptions?: KickerOptions | null;
      kickerChoice?: KickerChoice;
      needsServerPay?: boolean;
      x?: number | null;
    }) => {
      const {
        playerId,
        cardId,
        cardName,
        startZone,
        targetZone,
        commit,
        mode,
        spend,
        life,
        sources,
        play,
        faceDown,
        kickerOptions,
        kickerChoice,
        needsServerPay,
        x,
      } = args;
      if (gameId == null || !manaCommands || targetZone !== ZoneName.STACK) {
        deductResources(playerId, spend, life);
        commit(undefined, play);
        return;
      }

      const stackBefore = games.Selectors.getZone(store.getState(), gameId, playerId, ZoneName.STACK);
      const existingStackIds = new Set<number>(stackBefore?.order ?? []);
      const lastMessageBefore = lastMessage(store.getState(), gameId);
      const commanderTaxBefore = commanderTaxOf(playerId, cardName);

      commit({
        onSuccess: () => {
          if (!mountedRef.current) {
            return;
          }
          const stackNow = games.Selectors.getZone(store.getState(), gameId, playerId, ZoneName.STACK);
          const stackCardId = findMovedStackCardId(stackNow, existingStackIds, cardId, cardName);
          if (stackCardId == null) {
            deductResources(playerId, spend, life);
            return;
          }
          const restriction = () => findCastRestriction(
            store.getState(),
            gameId,
            { casterId: playerId, cardName, cardIds: [stackCardId, cardId] },
            lastMessageBefore,
            claimedNoticesRef.current,
          );
          const refuse = (reason: string) => offerCastRefusal({
            playerId,
            stackCardId,
            startZone,
            cardName,
            reason,
            commanderTaxBefore,
          });
          // The move posted CAST_RESTRICTED (a CantBeCast static forbids it): the automated payment would be refused,
          // so pay nothing and ask whether the spell goes back instead of leaving it on the stack unasked.
          const restrictedOnMove = faceDown ? null : restriction();
          if (restrictedOnMove != null) {
            refuse(restrictedOnMove);
            return;
          }
          // The server refused the payment with a CAST_RESTRICTED notice (a cast restriction, or timing): nothing is
          // paid or deducted, and the caster picks. A refusal without the notice keeps its old handling.
          const refusedWithNotice = (result: GameCommands.PayCostResult): boolean => {
            if (result.status !== 'refused' || result.failure !== undefined) {
              return false;
            }
            const why = restriction();
            if (why == null) {
              return false;
            }
            refuse(why);
            return true;
          };

          if (mode === 'auto') {
            // A spell with kicker, multikicker, buyback or an alternative cost the server advertises is not
            // paid behind the caster's back: the dialog offers the choice (default: not kicked, normal cost).
            const textOptions = faceDown ? null : kickerOptionsFromText(metaCacheRef.current.get(cardName)?.text);
            const payAuto = (kickerOptions: KickerOptions | null) => {
              const firstChoice = initialKickerChoice(kickerOptions);
              if (offersKickerChoice(kickerOptions)) {
                manaCommands.payCost({ cardId: stackCardId, preview: true, ...kickerParams(firstChoice) }, (result) => {
                  if (!mountedRef.current) {
                    return;
                  }
                  if (result.status === 'plan') {
                    setServerPayCost({
                      startZone,
                      commanderTaxBefore,
                      playerId,
                      cardId: stackCardId,
                      cardName,
                      plan: result.plan,
                      error: null,
                      kickerOptions,
                      kickerChoice: firstChoice,
                      hasX: planHasX(result.plan),
                      x: null,
                    });
                  } else if (result.status === 'unsupported') {
                    deductResources(playerId, spend, life);
                  }
                });
                return;
              }
              manaCommands.payCost({ cardId: stackCardId, ...kickerParams(firstChoice) }, (result) => {
                if (!mountedRef.current || refusedWithNotice(result)) {
                  return;
                }
                if (result.status === 'plan') {
                  if (result.plan.paid) {
                    return;
                  }
                  // Server did not auto-pay (e.g. cost-modifier static on board, needsChoice, or
                  // unsupported cost): surface the server's authoritative plan in PayCostDialog.
                  setServerPayCost({
                    startZone,
                    commanderTaxBefore,
                    playerId,
                    cardId: stackCardId,
                    cardName,
                    plan: result.plan,
                    error: null,
                    kickerOptions: null,
                    kickerChoice: firstChoice,
                    hasX: planHasX(result.plan),
                    x: null,
                  });
                } else if (result.status === 'unsupported') {
                  deductResources(playerId, spend, life);
                }
              });
            };
            if (faceDown || !queryCardSupport) {
              payAuto(textOptions);
            } else {
              void fetchAdvertisedAltCosts(queryCardSupport, gameId, cardName).then((altCosts) => {
                if (mountedRef.current) {
                  payAuto(withAdvertisedAltCost(textOptions, altCosts));
                }
              });
            }
            return;
          }

          if (needsServerPay && hasActiveKickerChoice(kickerChoice)) {
            manaCommands.payCost(
              { cardId: stackCardId, preview: true, ...kickerParams(kickerChoice) },
              (result) => {
                if (!mountedRef.current) {
                  return;
                }
                setServerPayCost({
                  startZone,
                  commanderTaxBefore,
                  playerId,
                  cardId: stackCardId,
                  cardName,
                  plan: result.status === 'plan' ? result.plan : null,
                  error: result.status === 'plan'
                    ? null
                    : result.status === 'unsupported'
                      ? 'unsupportedCommand'
                      : 'refused',
                  kickerOptions: kickerOptions ?? null,
                  kickerChoice: kickerChoice ?? initialKickerChoice(kickerOptions),
                  // Keep the X the caster already chose: the panel continues, it does not restart.
                  hasX: (result.status === 'plan' && planHasX(result.plan)) || x != null,
                  x: x ?? null,
                });
              },
            );
            return;
          }

          manaCommands.payCost(
            {
              cardId: stackCardId,
              payment: toWireMana(spend),
              ...(sources && sources.length > 0 ? { sources } : {}),
              ...(life > 0 ? { life } : {}),
              ...kickerParams(kickerChoice),
              ...(x != null ? { x } : {}),
            },
            (result) => {
              if (!mountedRef.current || refusedWithNotice(result)) {
                return;
              }
              if (result.status === 'plan' && result.plan.paid) {
                return;
              }
              // The server refused because restricted mana may not pay for this: nothing changed, so deduct
              // nothing here. The dialog shows why and offers the override (which resends with force).
              if (
                result.status === 'plan'
                && ((result.plan.restrictionRefusals?.length ?? 0) > 0 || hasActiveKickerChoice(kickerChoice))
              ) {
                setServerPayCost({
                  startZone,
                  commanderTaxBefore,
                  playerId,
                  cardId: stackCardId,
                  cardName,
                  plan: result.plan,
                  error: null,
                  kickerOptions: kickerOptions ?? null,
                  kickerChoice: kickerChoice ?? initialKickerChoice(kickerOptions),
                  hasX: planHasX(result.plan) || x != null,
                  x: x ?? null,
                });
                return;
              }
              if (result.status === 'refused' && kickerChoice?.altCost) {
                manaCommands.payCost({ cardId: stackCardId, preview: true }, (preview) => {
                  if (!mountedRef.current) {
                    return;
                  }
                  setServerPayCost({
                    startZone,
                    commanderTaxBefore,
                    playerId,
                    cardId: stackCardId,
                    cardName,
                    plan: preview.status === 'plan' ? preview.plan : null,
                    error: null,
                    kickerOptions: kickerOptions ?? null,
                    kickerChoice: { ...kickerChoice, altCost: false },
                    altCostRefused: true,
                    hasX: (preview.status === 'plan' && planHasX(preview.plan)) || x != null,
                    x: x ?? null,
                  });
                });
                return;
              }
              if (sources && sources.length > 0) {
                if (result.status === 'plan') {
                  setServerPayCost({
                    startZone,
                    commanderTaxBefore,
                    playerId,
                    cardId: stackCardId,
                    cardName,
                    plan: result.plan,
                    error: null,
                    kickerOptions: kickerOptions ?? null,
                    kickerChoice: kickerChoice ?? initialKickerChoice(kickerOptions),
                    hasX: planHasX(result.plan) || x != null,
                    x: x ?? null,
                  });
                } else if (result.status === 'refused') {
                  // A planned source may have been tapped/removed between preview and confirm: fetch a fresh
                  // server preview so the player sees an updated PayCostDialog instead of deducting unproduced mana.
                  manaCommands.payCost(
                    {
                      cardId: stackCardId,
                      preview: true,
                      ...kickerParams(kickerChoice),
                      ...(x != null ? { x } : {}),
                    },
                    (preview) => {
                      if (!mountedRef.current) {
                        return;
                      }
                      setServerPayCost({
                        startZone,
                        commanderTaxBefore,
                        playerId,
                        cardId: stackCardId,
                        cardName,
                        plan: preview.status === 'plan' ? preview.plan : null,
                        error: preview.status === 'plan'
                          ? null
                          : preview.status === 'unsupported'
                            ? 'unsupportedCommand'
                            : 'refused',
                        kickerOptions: kickerOptions ?? null,
                        kickerChoice: kickerChoice ?? initialKickerChoice(kickerOptions),
                        hasX: (preview.status === 'plan' && planHasX(preview.plan)) || x != null,
                        x: x ?? null,
                      });
                    },
                  );
                } else {
                  setServerPayCost({
                    startZone,
                    commanderTaxBefore,
                    playerId,
                    cardId: stackCardId,
                    cardName,
                    plan: null,
                    error: 'unsupportedCommand',
                    kickerOptions: kickerOptions ?? null,
                    kickerChoice: kickerChoice ?? initialKickerChoice(kickerOptions),
                    hasX: x != null,
                    x: x ?? null,
                  });
                }
                return;
              }
              // When the player explicitly chose a payment in CastManaDialog (including a reduced
              // partial spend for cost reductions / insufficient-mana override) and the server did
              // not deduct it, apply the chosen deduction client-side so it isn't silently dropped.
              if (
                result.status === 'unsupported'
                || result.status === 'refused'
                || (result.status === 'plan' && !result.plan.paid)
              ) {
                deductResources(playerId, spend, life);
              }
            },
          );
        },
      }, play);
    },
    [gameId, manaCommands, store, deductResources, queryCardSupport, commanderTaxOf, offerCastRefusal],
  );

  const evaluateWithMeta = useCallback(
    (args: GateCardPlayArgs, meta: SeatCardMeta | undefined, commit: GateCommitFn) => {
      if (gameId == null) {
        commit();
        return;
      }
      if (args.faceDown) {
        if (args.targetZone !== ZoneName.STACK || !hasMorphOrDisguise(meta)) {
          commit();
          return;
        }
        const countersMap = games.Selectors.getPlayer(store.getState(), gameId, args.startPlayerId)?.counters;
        const snapshot = readCounterSnapshot(countersMap);
        if (Object.keys(snapshot.manaCounterIds).length === 0) {
          commit();
          return;
        }
        const face: CastableFaceCost = { label: args.cardName, manaCost: '{3}', isLand: false };
        const plan = planManaPayment(face.manaCost, snapshot.pool, {
          commanderTax: 0,
          life: snapshot.lifeCounter?.value,
        });
        if (plan.status === 'auto' && payCostsAutomatically) {
          commitWithPayment({
            playerId: args.startPlayerId,
            cardId: args.cardId,
            cardName: args.cardName,
            startZone: args.startZone,
            targetZone: args.targetZone,
            commit,
            mode: 'auto',
            spend: plan.spend,
            life: plan.life,
            faceDown: true,
          });
          return;
        }
        setPending({
          playerId: args.startPlayerId,
          startZone: args.startZone,
          targetZone: args.targetZone,
          cardId: args.cardId,
          cardName: args.cardName,
          faces: [face],
          commanderTax: 0,
          faceDown: true,
          commit,
        });
        return;
      }
      const allFaces = extractCastableCosts(args.cardName, meta);
      if (allFaces.length === 0) {
        commit();
        return;
      }
      // The move already names its face (picked from the hand menu or the drop popup): price only that face.
      const named = args.activeFace ? allFaces.filter((f) => f.label === args.activeFace) : [];
      const faces = named.length === 1 ? named : allFaces;
      if (named.length === 1 && named[0].isLand) {
        // A land face is the turn's land play: no cost, no stack. A drop on the stack goes to the battlefield.
        commit(undefined, args.targetZone === ZoneName.STACK ? { activeFace: named[0].label, asLand: true } : undefined);
        return;
      }
      // Single-face land or zero-cost card passes right through.
      if (faces.length === 1 && faces[0].isLand) {
        commit();
        return;
      }

      const countersMap = games.Selectors.getPlayer(store.getState(), gameId, args.startPlayerId)?.counters;
      const snapshot = readCounterSnapshot(countersMap);
      // If the player has no mana counters at all (e.g. non-MTG server), don't gate.
      if (Object.keys(snapshot.manaCounterIds).length === 0) {
        commit();
        return;
      }

      const commanderTax = !isBuiltinZone(args.startZone)
        ? (snapshot.commanderTaxByCardLower.get(args.cardName.trim().toLowerCase()) ?? 0)
        : 0;

      const textKickerOptions = !args.faceDown && args.targetZone === ZoneName.STACK
        ? kickerOptionsFromText(meta?.text)
        : null;
      const textKickerManaCosts = !args.faceDown && args.targetZone === ZoneName.STACK
        ? kickerManaCostsFromText(meta?.text)
        : undefined;

      if (faces.length === 1) {
        const plan = planManaPayment(faces[0].manaCost, snapshot.pool, {
          commanderTax,
          life: snapshot.lifeCounter?.value,
        });
        if (plan.xCount === 0) {
          if (plan.status === 'free') {
            if (textKickerOptions != null && manaCommands != null) {
              commitWithPayment({
                playerId: args.startPlayerId,
                cardId: args.cardId,
                cardName: args.cardName,
                startZone: args.startZone,
                targetZone: args.targetZone,
                commit,
                mode: 'auto',
                spend: EMPTY_MANA_POOL,
                life: 0,
              });
              return;
            }
            commitWatchingRestriction({
              playerId: args.startPlayerId,
              cardId: args.cardId,
              cardName: args.cardName,
              startZone: args.startZone,
              targetZone: args.targetZone,
              commit,
            });
            return;
          }
          if (plan.status === 'auto' && payCostsAutomatically) {
            commitWithPayment({
              playerId: args.startPlayerId,
              cardId: args.cardId,
              cardName: args.cardName,
              startZone: args.startZone,
              targetZone: args.targetZone,
              commit,
              mode: 'auto',
              spend: plan.spend,
              life: plan.life,
            });
            return;
          }
        }
      }

      // Ambiguous choice, insufficient mana, or multi-face split/adventure/MDFC: open CastManaDialog.
      setPending({
        playerId: args.startPlayerId,
        startZone: args.startZone,
        targetZone: args.targetZone,
        cardId: args.cardId,
        cardName: args.cardName,
        faces,
        spellFaces: faces.map((f) => f.label).filter((label) => isSpellFace(meta, label, args.cardName)),
        commanderTax,
        kickerOptions: textKickerOptions,
        kickerManaCosts: textKickerManaCosts,
        commit,
      });
    },
    [gameId, manaCommands, store, commitWithPayment, commitWatchingRestriction, payCostsAutomatically],
  );

  const pendingCardId = pending?.cardId;
  const pendingCardName = pending?.cardName;
  const pendingTargetZone = pending?.targetZone;
  const pendingFaceDown = pending?.faceDown;

  useEffect(() => {
    if (
      pendingCardId == null
      || pendingCardName == null
      || pendingTargetZone !== ZoneName.STACK
      || pendingFaceDown
      || queryCardSupport == null
      || gameId == null
    ) {
      return;
    }
    let cancelled = false;
    void fetchAdvertisedAltCosts(queryCardSupport, gameId, pendingCardName).then((altCosts) => {
      if (cancelled || !mountedRef.current || !altCosts.some((a) => a.automated)) {
        return;
      }
      const altMana = altCostManaFromAdvertised(altCosts);
      setPending((prev) => (
        prev && prev.cardId === pendingCardId && prev.cardName === pendingCardName
          ? {
            ...prev,
            kickerOptions: withAdvertisedAltCost(prev.kickerOptions ?? null, altCosts),
            kickerManaCosts: {
              ...prev.kickerManaCosts,
              ...(altMana != null ? { altCost: altMana } : {}),
            },
          }
          : prev
      ));
    });
    return () => {
      cancelled = true;
    };
  }, [gameId, pendingCardId, pendingCardName, pendingTargetZone, pendingFaceDown, queryCardSupport]);

  const gateCardPlay = useCallback(
    (args: GateCardPlayArgs, commit: GateCommitFn) => {
      if (gameId == null || readOnly || (args.faceDown && args.targetZone !== ZoneName.STACK)) {
        commit();
        return;
      }
      const state = store.getState();
      const game = games.Selectors.getGame(state, gameId);
      const localPlayerId = games.Selectors.getLocalPlayerId(state, gameId);
      if (!game?.info.automateCardEffects || localPlayerId == null || args.startPlayerId !== localPlayerId) {
        commit();
        return;
      }
      if (!isCastSourceZone(args.startZone) || !args.cardName.trim()) {
        commit();
        return;
      }

      const cached = metaCacheRef.current.get(args.cardName);
      if (cached && (cached.typeLine || cached.manaCost != null)) {
        evaluateWithMeta(args, cached, commit);
        return;
      }

      if (inFlightRef.current.has(args.cardId)) {
        return;
      }
      inFlightRef.current.add(args.cardId);
      void lookupCard(args.cardName)
        .then((result) => {
          inFlightRef.current.delete(args.cardId);
          if (!mountedRef.current) {
            return;
          }
          // Verify card is still in the source zone before evaluating.
          const zoneNow = games.Selectors.getZone(store.getState(), gameId, args.startPlayerId, args.startZone);
          if (!zoneNow?.byId[args.cardId]) {
            return;
          }
          if (!result.found) {
            commit();
            return;
          }
          const meta = seatCardMetaFromLookup(result);
          metaCacheRef.current.set(args.cardName, meta);
          evaluateWithMeta(args, meta, commit);
        })
        .catch(() => {
          inFlightRef.current.delete(args.cardId);
          if (mountedRef.current) {
            commit();
          }
        });
    },
    [gameId, readOnly, store, evaluateWithMeta],
  );

  const gateMove = useCallback(
    (params: MoveCardParams, commit: GateCommitFn) => {
      if (
        gameId == null
        || readOnly
        || !isCastSourceZone(params.startZone)
        || !isCastTargetZone(params.targetZone)
        || params.startPlayerId !== params.targetPlayerId
      ) {
        commit();
        return;
      }
      const cards = params.cardsToMove?.card ?? [];
      if (cards.length !== 1 || (cards[0].faceDown && params.targetZone !== ZoneName.STACK)) {
        commit();
        return;
      }
      const cardId = cards[0].cardId;
      const sourceZone = games.Selectors.getZone(store.getState(), gameId, params.startPlayerId, params.startZone);
      const sourceCard = sourceZone?.byId[cardId];
      if (!sourceCard?.name) {
        commit();
        return;
      }
      gateCardPlay(
        {
          startPlayerId: params.startPlayerId,
          startZone: params.startZone,
          targetZone: params.targetZone,
          cardId,
          cardName: sourceCard.name,
          faceDown: Boolean(cards[0].faceDown),
          ...(cards[0].activeFace ? { activeFace: cards[0].activeFace } : {}),
        },
        commit,
      );
    },
    [gameId, readOnly, store, gateCardPlay],
  );

  const registerCardMeta = useCallback((metaByName: ReadonlyMap<string, SeatCardMeta>) => {
    for (const [name, meta] of metaByName.entries()) {
      metaCacheRef.current.set(name, meta);
    }
  }, []);

  const confirmPayment = useCallback(
    (
      spend: ManaPool,
      life: number,
      face?: CastableFaceCost,
      kickerChoice?: KickerChoice,
      needsServerPay?: boolean,
      x?: number | null,
    ) => {
      if (!pending) {
        return;
      }
      const current = pending;
      setPending(null);
      const asSpell = castsAsSpell(current, face);
      commitWithPayment({
        playerId: current.playerId,
        cardId: current.cardId,
        cardName: current.cardName,
        startZone: current.startZone,
        targetZone: asSpell ? ZoneName.STACK : current.targetZone,
        commit: current.commit,
        mode: 'chosen',
        spend,
        life,
        kickerOptions: current.kickerOptions,
        kickerChoice,
        needsServerPay,
        x,
        ...(face && !current.faceDown ? { play: { activeFace: face.label, asLand: false, ...(asSpell ? { asSpell } : {}) } } : {}),
      });
    },
    [pending, commitWithPayment],
  );

  const autoTapAndCast = useCallback(
    (
      autoTap: GameCommands.PayCostAutoTapPlan,
      face?: CastableFaceCost,
      kickerChoice?: KickerChoice,
      x?: number | null,
    ) => {
      if (!pending) {
        return;
      }
      const current = pending;
      setPending(null);
      const asSpell = castsAsSpell(current, face);
      commitWithPayment({
        playerId: current.playerId,
        cardId: current.cardId,
        cardName: current.cardName,
        startZone: current.startZone,
        targetZone: asSpell ? ZoneName.STACK : current.targetZone,
        commit: current.commit,
        mode: 'chosen',
        spend: fromWireMana(autoTap.spend),
        life: autoTap.life,
        sources: autoTap.steps.map((step) => ({
          cardId: step.cardId,
          abilityIndex: step.abilityIndex,
          ...(step.abilityKey ? { abilityKey: step.abilityKey } : {}),
          choice: step.choice,
        })),
        kickerOptions: current.kickerOptions,
        kickerChoice,
        x,
        ...(face && !current.faceDown ? { play: { activeFace: face.label, asLand: false, ...(asSpell ? { asSpell } : {}) } } : {}),
      });
    },
    [pending, commitWithPayment],
  );

  const castFree = useCallback((face?: CastableFaceCost) => {
    if (!pending) {
      return;
    }
    const current = pending;
    setPending(null);
    const asSpell = castsAsSpell(current, face);
    const play = face && !current.faceDown ? { activeFace: face.label, asLand: false, ...(asSpell ? { asSpell } : {}) } : undefined;
    if (current.faceDown) {
      current.commit(undefined, play);
      return;
    }
    commitWatchingRestriction({
      playerId: current.playerId,
      cardId: current.cardId,
      cardName: current.cardName,
      startZone: current.startZone,
      targetZone: asSpell ? ZoneName.STACK : current.targetZone,
      commit: current.commit,
      play,
    });
  }, [pending, commitWatchingRestriction]);

  // A land face picked in the dialog: played as that face onto the battlefield, nothing paid.
  const playLand = useCallback((face: CastableFaceCost) => {
    if (!pending) {
      return;
    }
    const current = pending;
    setPending(null);
    current.commit(undefined, { activeFace: face.label, asLand: true });
  }, [pending]);

  const cancel = useCallback(() => {
    setPending(null);
  }, []);

  const afterServerPayCost = useCallback(
    (offer: ServerPayCostOffer, x: number | null, result: GameCommands.PayCostResult) => {
      const { playerId, cardId, cardName, kickerOptions, kickerChoice, startZone, commanderTaxBefore } = offer;
      const hasX = offer.hasX === true;
      if (result.status === 'plan' && result.plan.paid) {
        setServerPayCost(null);
      } else if (result.status === 'plan') {
        setServerPayCost({
          startZone,
          commanderTaxBefore,
          playerId,
          cardId,
          cardName,
          plan: result.plan,
          error: null,
          kickerOptions,
          kickerChoice,
          hasX: hasX || planHasX(result.plan),
          x,
        });
      } else {
        setServerPayCost({
          startZone,
          commanderTaxBefore,
          playerId,
          cardId,
          cardName,
          plan: null,
          error: result.status === 'unsupported' ? 'unsupportedCommand' : 'refused',
          kickerOptions,
          kickerChoice,
          hasX,
          x,
        });
      }
    },
    [],
  );

  // One payment command per answer: a double click must not send the same pay_cost twice.
  const serverPayInFlightRef = useRef(false);

  const sendServerPayment = useCallback(
    (
      payment: GameCommands.PayCostPlan['pool'],
      life: number,
      options?: { force?: boolean; sources?: GameCommands.PayCostParams['sources'] },
    ) => {
      if (!manaCommands || !serverPayCost || serverPayInFlightRef.current) {
        return;
      }
      const { playerId, cardId, cardName, kickerChoice, startZone, commanderTaxBefore } = serverPayCost;
      const x = serverPayCost.x ?? null;
      const sendX = serverPayCost.hasX === true && x !== null;
      const lastMessageBefore = gameId != null ? lastMessage(store.getState(), gameId) : undefined;
      serverPreviewSeqRef.current += 1;
      setServerPreviewInFlight(false);
      serverPayInFlightRef.current = true;
      manaCommands.payCost(
        {
          cardId,
          payment,
          ...(options?.sources && options.sources.length > 0 ? { sources: options.sources } : {}),
          ...(options?.force ? { force: true } : {}),
          ...(life > 0 ? { life } : {}),
          ...kickerParams(kickerChoice),
          ...(sendX ? { x } : {}),
        },
        (result) => {
          serverPayInFlightRef.current = false;
          if (!mountedRef.current) {
            return;
          }
          // Refused with a CAST_RESTRICTED notice (cast restriction or timing): the caster picks (autotrice#2106).
          if (result.status === 'refused' && result.failure === undefined && gameId != null) {
            const why = findCastRestriction(
              store.getState(),
              gameId,
              { casterId: playerId, cardName, cardIds: [cardId] },
              lastMessageBefore,
              claimedNoticesRef.current,
            );
            if (why != null) {
              offerCastRefusal({ playerId, stackCardId: cardId, startZone, cardName, reason: why, commanderTaxBefore });
              return;
            }
          }
          afterServerPayCost(serverPayCost, x, result);
        },
      );
    },
    [gameId, store, manaCommands, serverPayCost, afterServerPayCost, offerCastRefusal],
  );

  const confirmServerPayCost = useCallback(
    (payment: GameCommands.PayCostPlan['pool'], life: number, force = false) => {
      sendServerPayment(payment, life, { force });
    },
    [sendServerPayment],
  );

  const confirmServerAutoTap = useCallback(
    (autoTap: GameCommands.PayCostAutoTapPlan) => {
      sendServerPayment(autoTap.spend, autoTap.life, {
        sources: autoTap.steps.map((step) => ({
          cardId: step.cardId,
          abilityIndex: step.abilityIndex,
          ...(step.abilityKey ? { abilityKey: step.abilityKey } : {}),
          choice: step.choice,
        })),
      });
    },
    [sendServerPayment],
  );

  const chooseServerKicker = useCallback(
    (choice: KickerChoice) => {
      if (!manaCommands || !serverPayCost) {
        return;
      }
      const seq = ++serverPreviewSeqRef.current;
      setServerPreviewInFlight(true);
      const { cardId, hasX, x } = serverPayCost;
      const sendX = hasX === true && x != null;
      setServerPayCost((prev) => (prev ? { ...prev, kickerChoice: choice } : prev));
      manaCommands.payCost(
        {
          cardId,
          preview: true,
          ...kickerParams(choice),
          ...(sendX ? { x } : {}),
          ...(serverExcludedSourceIds.length > 0 ? { excludedSourceIds: [...serverExcludedSourceIds] } : {}),
        },
        (result) => {
          if (!mountedRef.current || serverPreviewSeqRef.current !== seq) {
            return;
          }
          setServerPreviewInFlight(false);
          if (result.status === 'plan') {
            setServerPayCost((prev) => (
              prev && prev.cardId === cardId
                ? { ...prev, plan: result.plan, error: null, altCostRefused: false, hasX: prev.hasX === true || planHasX(result.plan) }
                : prev
            ));
          } else if (choice.altCost) {
            setServerPayCost((prev) => (
              prev && prev.cardId === cardId
                ? { ...prev, kickerChoice: { ...prev.kickerChoice, altCost: false }, altCostRefused: true }
                : prev
            ));
          }
        },
      );
    },
    [manaCommands, serverPayCost, serverExcludedSourceIds],
  );

  const chooseServerPayCostX = useCallback(
    (x: number) => {
      if (!manaCommands || !serverPayCost) {
        return;
      }
      const seq = ++serverPreviewSeqRef.current;
      setServerPreviewInFlight(true);
      const snapshot = serverPayCost;
      setServerPayCost({ ...snapshot, x });
      manaCommands.payCost(
        {
          cardId: snapshot.cardId,
          preview: true,
          ...kickerParams(snapshot.kickerChoice),
          x,
          ...(serverExcludedSourceIds.length > 0 ? { excludedSourceIds: [...serverExcludedSourceIds] } : {}),
        },
        (result) => {
          if (!mountedRef.current || serverPreviewSeqRef.current !== seq) {
            return;
          }
          setServerPreviewInFlight(false);
          setServerPayCost((prev) => {
            if (!prev || prev.cardId !== snapshot.cardId) {
              return prev;
            }
            if (result.status === 'plan' && result.plan.paid) {
              return null;
            }
            if (result.status === 'plan') {
              return {
                startZone: snapshot.startZone,
                commanderTaxBefore: snapshot.commanderTaxBefore,
                playerId: snapshot.playerId,
                cardId: snapshot.cardId,
                cardName: snapshot.cardName,
                plan: result.plan,
                error: null,
                kickerOptions: snapshot.kickerOptions,
                kickerChoice: snapshot.kickerChoice,
                hasX: snapshot.hasX === true || planHasX(result.plan),
                x,
              };
            }
            return {
              startZone: snapshot.startZone,
              commanderTaxBefore: snapshot.commanderTaxBefore,
              playerId: snapshot.playerId,
              cardId: snapshot.cardId,
              cardName: snapshot.cardName,
              plan: null,
              error: result.status === 'unsupported' ? 'unsupportedCommand' : 'refused',
              kickerOptions: snapshot.kickerOptions,
              kickerChoice: snapshot.kickerChoice,
              hasX: snapshot.hasX === true,
              x,
            };
          });
        },
      );
    },
    [manaCommands, serverPayCost, serverExcludedSourceIds],
  );

  const refreshServerPayCost = useCallback(() => {
    if (!manaCommands || !serverPayCost) {
      return;
    }
    const seq = ++serverPreviewSeqRef.current;
    setServerPreviewInFlight(true);
    const { cardId, kickerChoice, hasX, x } = serverPayCost;
    const sendX = hasX === true && x != null;
    manaCommands.payCost(
      {
        cardId,
        preview: true,
        ...kickerParams(kickerChoice),
        ...(sendX ? { x } : {}),
        ...(serverExcludedSourceIds.length > 0 ? { excludedSourceIds: [...serverExcludedSourceIds] } : {}),
      },
      (result) => {
        if (!mountedRef.current || serverPreviewSeqRef.current !== seq) {
          return;
        }
        setServerPreviewInFlight(false);
        if (result.status === 'plan') {
          setServerPayCost((prev) => (
            prev && prev.cardId === cardId
              ? { ...prev, plan: result.plan, error: null, hasX: prev.hasX === true || planHasX(result.plan) }
              : prev
          ));
        }
      },
    );
  }, [manaCommands, serverPayCost, serverExcludedSourceIds]);

  const repreviewServerWithExclusions = useCallback(
    (nextExcluded: readonly number[]) => {
      setServerExcludedSourceIds(nextExcluded);
      if (!manaCommands || !serverPayCost) {
        return;
      }
      const seq = ++serverPreviewSeqRef.current;
      setServerPreviewInFlight(true);
      const { cardId, kickerChoice, hasX, x } = serverPayCost;
      const sendX = hasX === true && x != null;
      manaCommands.payCost(
        {
          cardId,
          preview: true,
          ...kickerParams(kickerChoice),
          ...(sendX ? { x } : {}),
          ...(nextExcluded.length > 0 ? { excludedSourceIds: [...nextExcluded] } : {}),
        },
        (result) => {
          if (!mountedRef.current || serverPreviewSeqRef.current !== seq) {
            return;
          }
          setServerPreviewInFlight(false);
          if (result.status === 'plan') {
            setServerPayCost((prev) => (
              prev && prev.cardId === cardId
                ? { ...prev, plan: result.plan, error: null, hasX: prev.hasX === true || planHasX(result.plan) }
                : prev
            ));
          }
        },
      );
    },
    [manaCommands, serverPayCost],
  );

  const toggleServerExcludeSource = useCallback(
    (cardId: number) => {
      const nextExcluded = serverExcludedSourceIds.includes(cardId)
        ? serverExcludedSourceIds.filter((id) => id !== cardId)
        : [...serverExcludedSourceIds, cardId];
      repreviewServerWithExclusions(nextExcluded);
    },
    [serverExcludedSourceIds, repreviewServerWithExclusions],
  );

  const clearServerExcludedSources = useCallback(() => {
    repreviewServerWithExclusions([]);
  }, [repreviewServerWithExclusions]);

  const dismissServerPayCost = useCallback(() => {
    serverPreviewSeqRef.current += 1;
    setServerPreviewInFlight(false);
    setServerExcludedSourceIds([]);
    setServerPayCost(null);
  }, []);

  const gate = useMemo<ManaCastGate>(
    () => ({ gateMove, gateCardPlay, registerCardMeta }),
    [gateMove, gateCardPlay, registerCardMeta],
  );

  return {
    gameId,
    gate,
    pending,
    serverPayCost,
    serverPreviewInFlight,
    confirmPayment,
    autoTapAndCast,
    castFree,
    playLand,
    cancel,
    confirmServerPayCost,
    confirmServerAutoTap,
    serverExcludedSourceIds,
    toggleServerExcludeSource,
    clearServerExcludedSources,
    chooseServerKicker,
    chooseServerPayCostX,
    refreshServerPayCost,
    dismissServerPayCost,
    castRefusal,
    returnRefusedCast,
    keepRefusedCast,
    manaCommands,
  };
}

export function ManaCastGateProvider({
  controller,
  children,
}: {
  controller: ManaCastGateController;
  children: ReactNode;
}) {
  const {
    gameId,
    gate,
    pending,
    serverPayCost,
    serverPreviewInFlight,
    confirmPayment,
    autoTapAndCast,
    castFree,
    playLand,
    cancel,
    confirmServerPayCost,
    confirmServerAutoTap,
    serverExcludedSourceIds,
    toggleServerExcludeSource,
    clearServerExcludedSources,
    chooseServerKicker,
    chooseServerPayCostX,
    refreshServerPayCost,
    dismissServerPayCost,
    castRefusal,
    returnRefusedCast,
    keepRefusedCast,
    manaCommands,
  } = controller;

  const autoTapMode = usePreference('autoTapMode');
  const autoTapEnabled = autoTapMode !== 'off';
  const [pendingExcludedIds, setPendingExcludedIds] = useState<readonly number[]>([]);
  const [previewState, setPreviewState] = useState<{
    cardId: number;
    activeFace?: string;
    isLandFace?: boolean;
    kickerChoice: KickerChoice;
    x: number | null;
    paramsKey?: string;
  } | null>(null);
  const [serverPreview, setServerPreview] = useState<{
    cardId: number;
    key: string;
    paramsKey: string;
    plan: GameCommands.PayCostPlan | null;
  } | null>(null);
  const [castDialogAutoTapSteps, setCastDialogAutoTapSteps] = useState<readonly GameCommands.PayCostAutoTapStep[] | null>(null);
  const previewOwnerRef = useRef<symbol | null>(null);
  if (previewOwnerRef.current === null) {
    previewOwnerRef.current = Symbol('mana-cast-gate');
  }
  const previewSeqRef = useRef(0);
  const previewMountedRef = useRef(true);
  useEffect(() => {
    previewMountedRef.current = true;
    return () => {
      previewMountedRef.current = false;
    };
  }, []);

  // Read live counters and verify the pending card is still in its source zone.
  const countersMap = useAppSelector((state) =>
    gameId != null && pending != null
      ? games.Selectors.getPlayer(state, gameId, pending.playerId)?.counters
      : undefined,
  );
  const serverCountersMap = useAppSelector((state) =>
    gameId != null && serverPayCost != null
      ? games.Selectors.getPlayer(state, gameId, serverPayCost.playerId)?.counters
      : undefined,
  );
  const cardStillPresent = useAppSelector((state) =>
    gameId != null && pending != null
      ? games.Selectors.getZone(state, gameId, pending.playerId, pending.startZone)?.byId[pending.cardId] != null
      : false,
  );
  const stackCardStillPresent = useAppSelector((state) =>
    gameId != null && serverPayCost != null
      ? games.Selectors.getZone(state, gameId, serverPayCost.playerId, ZoneName.STACK)?.byId[serverPayCost.cardId] != null
      : false,
  );

  useEffect(() => {
    if (pending != null && !cardStillPresent) {
      cancel();
    }
  }, [pending, cardStillPresent, cancel]);

  useEffect(() => {
    if (serverPayCost != null && !stackCardStillPresent) {
      dismissServerPayCost();
    }
  }, [serverPayCost, stackCardStillPresent, dismissServerPayCost]);

  // An unwatched refusal says the spell is still on the stack: once it has left (resolved, countered, moved by hand),
  // the panel has nothing left to say.
  // Keyed on the refusal itself, so a queued one whose spell is gone too closes after the head does.
  const goneUnwatchedRefusal = useAppSelector((state) =>
    gameId != null && castRefusal?.unwatched === true && castRefusal.stackCardId >= 0
      && games.Selectors.getZone(state, gameId, castRefusal.playerId, ZoneName.STACK)?.byId[castRefusal.stackCardId] == null
      ? castRefusal
      : null,
  );
  useEffect(() => {
    if (goneUnwatchedRefusal != null) {
      keepRefusedCast();
    }
  }, [goneUnwatchedRefusal, keepRefusedCast]);

  const liveSnapshot = useMemo(() => readCounterSnapshot(countersMap), [countersMap]);
  const livePoolKey = pending != null
    ? `${liveSnapshot.pool.W},${liveSnapshot.pool.U},${liveSnapshot.pool.B},${liveSnapshot.pool.R},`
      + `${liveSnapshot.pool.G},${liveSnapshot.pool.C},${liveSnapshot.lifeCounter?.value ?? ''}`
    : null;
  const pendingCardId = pending?.cardId;
  const pendingStartZone = pending?.startZone;
  const pendingTargetZone = pending?.targetZone;
  const pendingFaceDown = pending?.faceDown ?? false;
  const activePreviewState = previewState?.cardId === pendingCardId ? previewState : null;
  const previewIsLand = activePreviewState?.isLandFace ?? Boolean(pending?.faces[0]?.isLand);
  const previewFace = previewIsLand
    ? undefined
    : (activePreviewState
      ? activePreviewState.activeFace
      : (pending && pending.faces.length > 1 ? pending.faces[0]?.label : undefined));
  const previewKicker = activePreviewState?.kickerChoice ?? initialKickerChoice(pending?.kickerOptions);
  const previewX = activePreviewState?.x ?? null;
  const expectedParamsKey = activePreviewState?.paramsKey
    ?? castManaPreviewParamsKey(previewFace, previewIsLand, previewKicker, previewX);
  const expectedPreviewKey = `${pendingCardId ?? ''}|${expectedParamsKey}|${livePoolKey ?? ''}|${pendingExcludedIds.join(',')}`;

  useEffect(() => {
    setPendingExcludedIds([]);
    setCastDialogAutoTapSteps(null);
  }, [pendingCardId]);

  const togglePendingExcludeSource = useCallback((cardId: number) => {
    setPendingExcludedIds((prev) => (
      prev.includes(cardId) ? prev.filter((id) => id !== cardId) : [...prev, cardId]
    ));
  }, []);

  const clearPendingExcludedSources = useCallback(() => {
    setPendingExcludedIds([]);
  }, []);

  useEffect(() => {
    if (
      pendingCardId == null
      || pendingStartZone == null
      || !cardStillPresent
      || pendingTargetZone !== ZoneName.STACK
      || pendingFaceDown
      || previewIsLand
      || !manaCommands
    ) {
      setServerPreview(null);
      return;
    }
    const seq = ++previewSeqRef.current;
    const cardId = pendingCardId;
    const reqKey = expectedPreviewKey;
    const reqParamsKey = expectedParamsKey;
    manaCommands.payCost(
      {
        cardId,
        zone: pendingStartZone,
        preview: true,
        ...(previewFace ? { activeFace: previewFace } : {}),
        ...kickerParams(previewKicker),
        ...(previewX != null ? { x: previewX } : {}),
        ...(pendingExcludedIds.length > 0 ? { excludedSourceIds: [...pendingExcludedIds] } : {}),
      },
      (result) => {
        if (!previewMountedRef.current || previewSeqRef.current !== seq) {
          return;
        }
        if (result.status === 'plan' && !result.plan.paid) {
          setServerPreview({ cardId, key: reqKey, paramsKey: reqParamsKey, plan: result.plan });
        } else {
          setServerPreview(null);
        }
      },
    );
  }, [
    pendingCardId,
    pendingStartZone,
    pendingTargetZone,
    pendingFaceDown,
    previewIsLand,
    cardStillPresent,
    manaCommands,
    previewFace,
    previewKicker,
    previewX,
    livePoolKey,
    pendingExcludedIds,
    expectedParamsKey,
    expectedPreviewKey,
  ]);

  const handlePreviewChange = useCallback(
    (params: CastManaPreviewParams) => {
      if (pending == null) {
        return;
      }
      const nextCardId = pending.cardId;
      const nextIsLand = Boolean(params.isLandFace);
      const nextParamsKey = params.paramsKey
        ?? castManaPreviewParamsKey(params.activeFace, nextIsLand, params.kickerChoice, params.x);
      setPreviewState((prev) => (
        prev
        && prev.cardId === nextCardId
        && prev.activeFace === params.activeFace
        && Boolean(prev.isLandFace) === nextIsLand
        && prev.kickerChoice.kicks === params.kickerChoice.kicks
        && prev.kickerChoice.buyback === params.kickerChoice.buyback
        && prev.kickerChoice.altCost === params.kickerChoice.altCost
        && Boolean(prev.kickerChoice.sendsZeroKicks) === Boolean(params.kickerChoice.sendsZeroKicks)
        && prev.x === params.x
        && prev.paramsKey === nextParamsKey
          ? prev
          : { cardId: nextCardId, ...params, isLandFace: nextIsLand, paramsKey: nextParamsKey }
      ));
    },
    [pending],
  );

  const handleServerXChange = useCallback(
    (x: number | null) => {
      if (pending == null) {
        return;
      }
      const nextCardId = pending.cardId;
      setPreviewState((prev) => {
        const nextActiveFace = prev?.cardId === nextCardId ? prev.activeFace : previewFace;
        const nextIsLand = prev?.cardId === nextCardId ? Boolean(prev.isLandFace) : previewIsLand;
        const nextKicker = prev?.cardId === nextCardId ? prev.kickerChoice : initialKickerChoice(pending.kickerOptions);
        return {
          cardId: nextCardId,
          activeFace: nextActiveFace,
          isLandFace: nextIsLand,
          kickerChoice: nextKicker,
          x,
          paramsKey: castManaPreviewParamsKey(nextActiveFace, nextIsLand, nextKicker, x),
        };
      });
    },
    [pending, previewFace, previewIsLand],
  );

  const serverSnapshot = useMemo(() => readCounterSnapshot(serverCountersMap), [serverCountersMap]);
  const serverPoolKey = serverPayCost != null
    ? `${serverSnapshot.pool.W},${serverSnapshot.pool.U},${serverSnapshot.pool.B},${serverSnapshot.pool.R},`
      + `${serverSnapshot.pool.G},${serverSnapshot.pool.C},${serverSnapshot.lifeCounter?.value ?? ''}`
    : null;
  const lastServerPoolRef = useRef<{ cardId: number; key: string } | null>(null);
  useEffect(() => {
    if (serverPayCost == null || serverPoolKey == null) {
      lastServerPoolRef.current = null;
      return;
    }
    const prev = lastServerPoolRef.current;
    lastServerPoolRef.current = { cardId: serverPayCost.cardId, key: serverPoolKey };
    if (prev && prev.cardId === serverPayCost.cardId && prev.key !== serverPoolKey) {
      refreshServerPayCost();
    }
  }, [serverPayCost, serverPoolKey, refreshServerPayCost]);

  const pendingPreviewStale = Boolean(
    pending != null
    && !previewIsLand
    && (!serverPreview || serverPreview.cardId !== pending.cardId || serverPreview.key !== expectedPreviewKey),
  );
  const pendingAutoTapSteps = autoTapEnabled
    && pending
    && cardStillPresent
    && !pendingFaceDown
    && !previewIsLand
    && castDialogAutoTapSteps
    && castDialogAutoTapSteps.length > 0
    ? castDialogAutoTapSteps
    : null;
  const serverXReady = serverPayCost != null
    && (!serverPayCost.hasX || (serverPayCost.x != null && serverPayCost.plan?.xPaid === serverPayCost.x));
  const serverAutoTapSteps = autoTapEnabled
    && serverPayCost
    && stackCardStillPresent
    && !serverPreviewInFlight
    && serverXReady
    && !serverPayCost.error
    && serverPayCost.plan
    && !serverPayCost.plan.paid
    && serverPayCost.plan.status === 'insufficient'
    && serverPayCost.plan.autoTap?.feasible
    && serverPayCost.plan.autoTap.steps.length > 0
    ? serverPayCost.plan.autoTap.steps
    : null;

  useEffect(() => {
    const owner = previewOwnerRef.current!;
    if (pending && pendingAutoTapSteps) {
      setAutoTapPreview(pending.playerId, pendingAutoTapSteps, owner);
      return () => {
        clearAutoTapPreview(owner);
      };
    }
    if (serverPayCost && serverAutoTapSteps) {
      setAutoTapPreview(serverPayCost.playerId, serverAutoTapSteps, owner);
      return () => {
        clearAutoTapPreview(owner);
      };
    }
    clearAutoTapPreview(owner);
    return undefined;
  }, [pending, pendingAutoTapSteps, serverPayCost, serverAutoTapSteps]);

  // The radial menu dims colours the open cost can't use.
  const pendingFaces = pending?.faces;
  const pendingTax = pending?.commanderTax ?? 0;
  const serverCost = serverPayCost?.plan?.cost;
  const payCostColors = useMemo(() => {
    if (pendingFaces && cardStillPresent) {
      const costs = pendingFaces.filter((face) => !face.isLand).map((face) => parseManaCostPips(face.manaCost));
      return manaColorsThatHelp(costs, liveSnapshot.pool, pendingTax);
    }
    if (serverCost != null && stackCardStillPresent) {
      return manaColorsThatHelp([parseManaCostPips(serverCost)], serverSnapshot.pool);
    }
    return null;
  }, [pendingFaces, pendingTax, cardStillPresent, liveSnapshot.pool, serverCost, stackCardStillPresent, serverSnapshot.pool]);

  return (
    <ManaCastGateContext.Provider value={gate}>
      <PayCostColorsContext.Provider value={payCostColors}>
        {children}
      </PayCostColorsContext.Provider>
      {pending && cardStillPresent && (
        <CastManaDialog
          key={pending.cardId}
          cardName={pending.cardName}
          faces={pending.faces}
          commanderTax={pending.commanderTax}
          pool={liveSnapshot.pool}
          availableLife={liveSnapshot.lifeCounter?.value}
          kickerOptions={pending.kickerOptions}
          kickerManaCosts={pending.kickerManaCosts}
          serverPlan={serverPreview?.cardId === pending.cardId ? serverPreview.plan : null}
          autoTapStale={pendingPreviewStale}
          serverPreviewParamsKey={serverPreview?.cardId === pending.cardId ? serverPreview.paramsKey : undefined}
          serverX={previewX}
          onServerXChange={handleServerXChange}
          onPreviewChange={handlePreviewChange}
          onAutoTapStepsChange={setCastDialogAutoTapSteps}
          onPayAndCast={confirmPayment}
          onCastFree={castFree}
          onPlayLand={playLand}
          autoTapEnabled={autoTapEnabled}
          excludedSourceIds={pendingExcludedIds}
          onToggleExcludeSource={togglePendingExcludeSource}
          onClearExcludedSources={clearPendingExcludedSources}
          onAutoTapAndCast={autoTapAndCast}
          onCancel={cancel}
        />
      )}
      {serverPayCost && stackCardStillPresent && (
        <PayCostDialog
          cardName={serverPayCost.cardName}
          plan={serverPayCost.plan}
          error={serverPayCost.error}
          kickerOptions={serverPayCost.kickerOptions}
          kickerChoice={serverPayCost.kickerChoice}
          onKickerChange={chooseServerKicker}
          altCostRefused={serverPayCost.altCostRefused}
          hasX={serverPayCost.hasX}
          x={serverPayCost.x ?? null}
          onXChange={chooseServerPayCostX}
          onConfirm={confirmServerPayCost}
          onPayByHand={dismissServerPayCost}
          autoTapEnabled={autoTapEnabled}
          autoTapStale={serverPreviewInFlight}
          excludedSourceIds={serverExcludedSourceIds}
          onToggleExcludeSource={toggleServerExcludeSource}
          onClearExcludedSources={clearServerExcludedSources}
          onAutoTapAndPay={confirmServerAutoTap}
          onCancel={dismissServerPayCost}
        />
      )}
      {castRefusal && (
        <CastRefusedPanel
          key={`${castRefusal.stackCardId}:${castRefusal.unwatched ? 'unwatched' : 'watched'}`}
          cardName={castRefusal.cardName}
          reason={castRefusal.reason}
          onReturn={castRefusal.unwatched ? undefined : returnRefusedCast}
          onKeep={keepRefusedCast}
        />
      )}
    </ManaCastGateContext.Provider>
  );
}
