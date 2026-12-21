import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useStore } from 'react-redux';

import { games } from '@autotrice/data';
import { useWebClient } from '@autotrice/data/react';
import { ZoneName, isBuiltinZone, type GameCommands } from '@autotrice/sockatrice';
import type { MoveCardParams } from '@autotrice/sockatrice/generated';
import { usePreference } from '@app/hooks';
import { lookupCard } from '@app/services';
import { useAppSelector, type RootState } from '@app/store';

import { hasMorphOrDisguise } from '../context-menus/CardContextMenu/handCardMenu.actions';
import { useManaCommands } from './GameBoardCell/useManaCommands';
import { useIncrementCounterFor } from './GameBoardCell/usePlayerCounterCommands';
import CastManaDialog, { type CastManaPreviewParams } from './PlayerBoard/CastManaDialog';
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
  kickerManaCostsFromText,
  kickerOptionsFromText,
  kickerParams,
  withAdvertisedAltCost,
  NO_KICKER_CHOICE,
  type KickerChoice,
  type KickerManaCosts,
  type KickerOptions,
} from './PlayerBoard/kickerOptions';
import { seatCardMetaFromLookup, type SeatCardMeta } from './PlayerBoard/useSeatCardMetadata';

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
}

function readCounterSnapshot(
  countersMap: Record<number, { id: number; name: string; count: number }> | undefined,
): PlayerCounterSnapshot {
  const pool: ManaPool = { ...EMPTY_MANA_POOL };
  const manaCounterIds: Partial<Record<ManaPoolKey, number>> = {};
  const commanderTaxByCardLower = new Map<string, number>();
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
      }
    }
  }

  return { pool, manaCounterIds, lifeCounter, commanderTaxByCardLower };
}

/**
 * The reason of the newest CAST_RESTRICTED notice for @p cardName cast by @p playerId that came in after @p since
 * (the last log line before the cast), or null when none did. The server posts it when the move to the stack breaks a
 * CantBeCast static (advisory) and when it refuses the automated payment for it (or for timing), always before the
 * command's answer, so the answer's callback can read it.
 */
export function findCastRestriction(
  state: RootState,
  gameId: number,
  playerId: number,
  cardName: string,
  since: unknown,
): string | null {
  const messages = games.Selectors.getMessages(state, gameId);
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i];
    if (message === since) {
      break;
    }
    const descriptor = message.descriptor;
    if (
      message.playerId === playerId
      && descriptor?.kind === 'castRestricted'
      && descriptor.params.cardName === cardName
    ) {
      return descriptor.params.reason;
    }
  }
  return null;
}

function toWireMana(pool: ManaPool): GameCommands.PayCostPlan['pool'] {
  return { w: pool.W, u: pool.U, b: pool.B, r: pool.R, g: pool.G, c: pool.C };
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
}

/** A cast the rules forbid: the spell went back where it came from, and this says why. */
export interface CastRefusal {
  cardName: string;
  reason: string;
}

export interface ManaCastGateController {
  gameId: number | undefined;
  gate: ManaCastGate;
  pending: PendingCast | null;
  serverPayCost: ServerPayCostOffer | null;
  confirmPayment: (
    spend: ManaPool,
    life: number,
    face?: CastableFaceCost,
    kickerChoice?: KickerChoice,
    needsServerPay?: boolean,
    x?: number | null,
  ) => void;
  castFree: (face?: CastableFaceCost) => void;
  playLand: (face: CastableFaceCost) => void;
  cancel: () => void;
  confirmServerPayCost: (payment: GameCommands.PayCostPlan['pool'], life: number, force?: boolean) => void;
  chooseServerKicker: (choice: KickerChoice) => void;
  chooseServerPayCostX: (x: number) => void;
  refreshServerPayCost: () => void;
  dismissServerPayCost: () => void;
  castRefusal: CastRefusal | null;
  dismissCastRefusal: () => void;
  manaCommands: ReturnType<typeof useManaCommands>;
}

const ManaCastGateContext = createContext<ManaCastGate | null>(null);

export function useManaCastGate(): ManaCastGate | null {
  return useContext(ManaCastGateContext);
}

function isCastSourceZone(zoneName: string): boolean {
  return zoneName === ZoneName.HAND || !isBuiltinZone(zoneName);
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
  const webClient = useWebClient();
  const incrementCounter = useIncrementCounterFor(gameId);
  // Off, a cast or activation never pays its cost behind the player's back: it opens the cost dialog instead.
  const payCostsAutomatically = usePreference('payCostsAutomatically');
  const store = useStore<RootState>();
  const [pending, setPending] = useState<PendingCast | null>(null);
  const [serverPayCost, setServerPayCost] = useState<ServerPayCostOffer | null>(null);
  const [castRefusal, setCastRefusal] = useState<CastRefusal | null>(null);
  const metaCacheRef = useRef<Map<string, SeatCardMeta>>(new Map());
  const queryCardSupport = useCardSupportQuery();
  const inFlightRef = useRef<Set<number>>(new Set());
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Reset pending prompts if switching games or entering read-only mode.
  useEffect(() => {
    setPending(null);
    setServerPayCost(null);
    setCastRefusal(null);
  }, [gameId, readOnly]);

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

  /**
   * A cast the rules forbid (autotrice#2106): nothing is paid, the spell goes back from the stack to the zone it was
   * cast from (as if the cast were cancelled), and the reason is shown.
   */
  const returnRefusedCast = useCallback(
    (playerId: number, stackCardId: number, startZone: string | undefined, cardName: string, reason: string) => {
      if (gameId == null) {
        return;
      }
      webClient.request.game.moveCard(gameId, {
        startPlayerId: playerId,
        startZone: ZoneName.STACK,
        cardsToMove: { card: [{ cardId: stackCardId }] },
        targetPlayerId: playerId,
        targetZone: startZone ?? ZoneName.HAND,
        x: -1,
        y: 0,
        isReversed: false,
      } as MoveCardParams);
      setServerPayCost(null);
      setCastRefusal({ cardName, reason });
    },
    [gameId, webClient],
  );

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
      const messagesBefore = games.Selectors.getMessages(store.getState(), gameId);
      const lastMessageBefore = messagesBefore[messagesBefore.length - 1];
      commit({
        onSuccess: () => {
          if (!mountedRef.current) {
            return;
          }
          const why = findCastRestriction(store.getState(), gameId, playerId, cardName, lastMessageBefore);
          if (why == null) {
            return;
          }
          const stackNow = games.Selectors.getZone(store.getState(), gameId, playerId, ZoneName.STACK);
          const stackCardId = findMovedStackCardId(stackNow, existingStackIds, cardId, cardName);
          if (stackCardId != null) {
            returnRefusedCast(playerId, stackCardId, startZone, cardName, why);
          }
        },
      }, play);
    },
    [gameId, store, returnRefusedCast],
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
      const messagesBefore = games.Selectors.getMessages(store.getState(), gameId);
      const lastMessageBefore = messagesBefore[messagesBefore.length - 1];
      const restriction = () => findCastRestriction(store.getState(), gameId, playerId, cardName, lastMessageBefore);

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
          // The move posted CAST_RESTRICTED (a CantBeCast static forbids it): the automated payment would be refused,
          // so pay nothing and send the spell back instead of leaving it on the stack.
          const restrictedOnMove = faceDown ? null : restriction();
          if (restrictedOnMove != null) {
            returnRefusedCast(playerId, stackCardId, startZone, cardName, restrictedOnMove);
            return;
          }
          // The server refused the payment and said why (cast restriction or timing): the cast does not happen.
          const returnIfForbidden = (result: GameCommands.PayCostResult): boolean => {
            if (result.status !== 'refused' || result.failure !== undefined) {
              return false;
            }
            const why = restriction();
            if (why == null) {
              return false;
            }
            returnRefusedCast(playerId, stackCardId, startZone, cardName, why);
            return true;
          };

          if (mode === 'auto') {
            // A spell with kicker, multikicker, buyback or an alternative cost the server advertises is not
            // paid behind the caster's back: the dialog offers the choice (default: not kicked, normal cost).
            const textOptions = faceDown ? null : kickerOptionsFromText(metaCacheRef.current.get(cardName)?.text);
            const payAuto = (kickerOptions: KickerOptions | null) => {
              if (kickerOptions) {
                manaCommands.payCost({ cardId: stackCardId, preview: true }, (result) => {
                  if (!mountedRef.current) {
                    return;
                  }
                  if (result.status === 'plan') {
                    setServerPayCost({
                      startZone,
                      playerId,
                      cardId: stackCardId,
                      cardName,
                      plan: result.plan,
                      error: null,
                      kickerOptions,
                      kickerChoice: NO_KICKER_CHOICE,
                      hasX: planHasX(result.plan),
                      x: null,
                    });
                  } else if (result.status === 'unsupported') {
                    deductResources(playerId, spend, life);
                  }
                });
                return;
              }
              manaCommands.payCost({ cardId: stackCardId }, (result) => {
                if (!mountedRef.current || returnIfForbidden(result)) {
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
                    playerId,
                    cardId: stackCardId,
                    cardName,
                    plan: result.plan,
                    error: null,
                    kickerOptions: null,
                    kickerChoice: NO_KICKER_CHOICE,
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
                  kickerChoice: kickerChoice ?? NO_KICKER_CHOICE,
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
              ...(life > 0 ? { life } : {}),
              ...kickerParams(kickerChoice),
              ...(x != null ? { x } : {}),
            },
            (result) => {
              if (!mountedRef.current || returnIfForbidden(result)) {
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
                  playerId,
                  cardId: stackCardId,
                  cardName,
                  plan: result.plan,
                  error: null,
                  kickerOptions: kickerOptions ?? null,
                  kickerChoice: kickerChoice ?? NO_KICKER_CHOICE,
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
    [gameId, manaCommands, store, deductResources, queryCardSupport, returnRefusedCast],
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
      commitWithPayment({
        playerId: current.playerId,
        cardId: current.cardId,
        cardName: current.cardName,
        startZone: current.startZone,
        targetZone: current.targetZone,
        commit: current.commit,
        mode: 'chosen',
        spend,
        life,
        kickerOptions: current.kickerOptions,
        kickerChoice,
        needsServerPay,
        x,
        ...(face && !current.faceDown ? { play: { activeFace: face.label, asLand: false } } : {}),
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
    const play = face && !current.faceDown ? { activeFace: face.label, asLand: false } : undefined;
    if (current.faceDown) {
      current.commit(undefined, play);
      return;
    }
    commitWatchingRestriction({
      playerId: current.playerId,
      cardId: current.cardId,
      cardName: current.cardName,
      startZone: current.startZone,
      targetZone: current.targetZone,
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
      const { playerId, cardId, cardName, kickerOptions, kickerChoice, startZone } = offer;
      const hasX = offer.hasX === true;
      if (result.status === 'plan' && result.plan.paid) {
        setServerPayCost(null);
      } else if (result.status === 'plan') {
        setServerPayCost({
          startZone,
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

  const confirmServerPayCost = useCallback(
    (payment: GameCommands.PayCostPlan['pool'], life: number, force = false) => {
      if (!manaCommands || !serverPayCost || serverPayInFlightRef.current) {
        return;
      }
      const { playerId, cardId, cardName, kickerChoice, startZone } = serverPayCost;
      const x = serverPayCost.x ?? null;
      const sendX = serverPayCost.hasX === true && x !== null;
      const messagesBefore = gameId != null ? games.Selectors.getMessages(store.getState(), gameId) : [];
      const lastMessageBefore = messagesBefore[messagesBefore.length - 1];
      serverPayInFlightRef.current = true;
      manaCommands.payCost(
        {
          cardId,
          payment,
          ...(force ? { force: true } : {}),
          ...(life > 0 ? { life } : {}),
          ...kickerParams(kickerChoice),
          ...(sendX ? { x } : {}),
        },
        (result) => {
          serverPayInFlightRef.current = false;
          if (!mountedRef.current) {
            return;
          }
          // Refused with a CAST_RESTRICTED notice (cast restriction or timing): the spell goes back (autotrice#2106).
          if (result.status === 'refused' && result.failure === undefined && gameId != null) {
            const why = findCastRestriction(store.getState(), gameId, playerId, cardName, lastMessageBefore);
            if (why != null) {
              returnRefusedCast(playerId, cardId, startZone, cardName, why);
              return;
            }
          }
          afterServerPayCost(serverPayCost, x, result);
        },
      );
    },
    [gameId, store, manaCommands, serverPayCost, afterServerPayCost, returnRefusedCast],
  );

  const chooseServerKicker = useCallback(
    (choice: KickerChoice) => {
      if (!manaCommands || !serverPayCost) {
        return;
      }
      const { cardId, hasX, x } = serverPayCost;
      const sendX = hasX === true && x != null;
      setServerPayCost((prev) => (prev ? { ...prev, kickerChoice: choice } : prev));
      manaCommands.payCost({ cardId, preview: true, ...kickerParams(choice), ...(sendX ? { x } : {}) }, (result) => {
        if (mountedRef.current && result.status === 'plan') {
          setServerPayCost((prev) => (
            prev && prev.cardId === cardId
              ? { ...prev, plan: result.plan, error: null, altCostRefused: false, hasX: prev.hasX === true || planHasX(result.plan) }
              : prev
          ));
        } else if (mountedRef.current && choice.altCost) {
          setServerPayCost((prev) => (
            prev && prev.cardId === cardId
              ? { ...prev, kickerChoice: { ...prev.kickerChoice, altCost: false }, altCostRefused: true }
              : prev
          ));
        }
      });
    },
    [manaCommands, serverPayCost],
  );

  const chooseServerPayCostX = useCallback(
    (x: number) => {
      if (!manaCommands || !serverPayCost) {
        return;
      }
      setServerPayCost({ ...serverPayCost, x });
      manaCommands.payCost(
        { cardId: serverPayCost.cardId, preview: true, ...kickerParams(serverPayCost.kickerChoice), x },
        (result) => {
          if (!mountedRef.current) {
            return;
          }
          afterServerPayCost(serverPayCost, x, result);
        },
      );
    },
    [manaCommands, serverPayCost, afterServerPayCost],
  );

  const refreshServerPayCost = useCallback(() => {
    if (!manaCommands || !serverPayCost) {
      return;
    }
    const { cardId, kickerChoice, hasX, x } = serverPayCost;
    const sendX = hasX === true && x != null;
    manaCommands.payCost({ cardId, preview: true, ...kickerParams(kickerChoice), ...(sendX ? { x } : {}) }, (result) => {
      if (mountedRef.current && result.status === 'plan') {
        setServerPayCost((prev) => (
          prev && prev.cardId === cardId
            ? { ...prev, plan: result.plan, error: null, hasX: prev.hasX === true || planHasX(result.plan) }
            : prev
        ));
      }
    });
  }, [manaCommands, serverPayCost]);

  const dismissServerPayCost = useCallback(() => {
    setServerPayCost(null);
  }, []);

  const dismissCastRefusal = useCallback(() => {
    setCastRefusal(null);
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
    confirmPayment,
    castFree,
    playLand,
    cancel,
    confirmServerPayCost,
    chooseServerKicker,
    chooseServerPayCostX,
    refreshServerPayCost,
    dismissServerPayCost,
    castRefusal,
    dismissCastRefusal,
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
    confirmPayment,
    castFree,
    playLand,
    cancel,
    confirmServerPayCost,
    chooseServerKicker,
    chooseServerPayCostX,
    refreshServerPayCost,
    dismissServerPayCost,
    castRefusal,
    dismissCastRefusal,
    manaCommands,
  } = controller;

  const [previewState, setPreviewState] = useState<{
    cardId: number;
    activeFace?: string;
    kickerChoice: KickerChoice;
    x: number | null;
  } | null>(null);
  const [serverPreview, setServerPreview] = useState<{
    cardId: number;
    plan: GameCommands.PayCostPlan | null;
  } | null>(null);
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
  const previewFace = activePreviewState?.activeFace ?? (pending && pending.faces.length > 1 && !pending.faces[0]?.isLand
    ? pending.faces[0]?.label
    : undefined);
  const previewKicker = activePreviewState?.kickerChoice ?? NO_KICKER_CHOICE;
  const previewX = activePreviewState?.x ?? null;

  useEffect(() => {
    if (
      pendingCardId == null
      || pendingStartZone == null
      || !cardStillPresent
      || pendingTargetZone !== ZoneName.STACK
      || pendingFaceDown
      || !manaCommands
    ) {
      setServerPreview(null);
      return;
    }
    const seq = ++previewSeqRef.current;
    const cardId = pendingCardId;
    manaCommands.payCost(
      {
        cardId,
        zone: pendingStartZone,
        preview: true,
        ...(previewFace ? { activeFace: previewFace } : {}),
        ...kickerParams(previewKicker),
        ...(previewX != null ? { x: previewX } : {}),
      },
      (result) => {
        if (!previewMountedRef.current || previewSeqRef.current !== seq) {
          return;
        }
        if (result.status === 'plan' && !result.plan.paid) {
          setServerPreview({ cardId, plan: result.plan });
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
    cardStillPresent,
    manaCommands,
    previewFace,
    previewKicker,
    previewX,
    livePoolKey,
  ]);

  const handlePreviewChange = useCallback(
    (params: CastManaPreviewParams) => {
      if (pending == null) {
        return;
      }
      const nextCardId = pending.cardId;
      setPreviewState((prev) => (
        prev
        && prev.cardId === nextCardId
        && prev.activeFace === params.activeFace
        && prev.kickerChoice.kicks === params.kickerChoice.kicks
        && prev.kickerChoice.buyback === params.kickerChoice.buyback
        && prev.kickerChoice.altCost === params.kickerChoice.altCost
        && prev.x === params.x
          ? prev
          : { cardId: nextCardId, ...params }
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
      setPreviewState((prev) => ({
        cardId: nextCardId,
        activeFace: prev?.cardId === nextCardId ? prev.activeFace : previewFace,
        kickerChoice: prev?.cardId === nextCardId ? prev.kickerChoice : NO_KICKER_CHOICE,
        x,
      }));
    },
    [pending, previewFace],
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

  return (
    <ManaCastGateContext.Provider value={gate}>
      {children}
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
          serverX={previewX}
          onServerXChange={handleServerXChange}
          onPreviewChange={handlePreviewChange}
          onPayAndCast={confirmPayment}
          onCastFree={castFree}
          onPlayLand={playLand}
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
          onCancel={dismissServerPayCost}
        />
      )}
      {castRefusal && (
        <CastRefusedPanel
          cardName={castRefusal.cardName}
          reason={castRefusal.reason}
          onClose={dismissCastRefusal}
        />
      )}
    </ManaCastGateContext.Provider>
  );
}
