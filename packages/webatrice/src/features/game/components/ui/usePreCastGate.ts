import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type RefObject, type SetStateAction } from 'react';
import { useStore } from 'react-redux';

import { games } from '@autotrice/data';
import { ZoneName, isBuiltinZone, type GameCommands } from '@autotrice/sockatrice';
import type { MoveCardParams } from '@autotrice/sockatrice/generated';
import { useMountedRef, usePreference } from '@app/hooks';
import { lookupCard } from '@app/services';
import type { RootState } from '@app/store';

import { fromWireMana, toWireMana } from '../../utils/wireMana';
import { isSpellFace } from '../context-menus/CardContextMenu/castFaces';
import { hasMorphOrDisguise } from '../context-menus/CardContextMenu/handCardMenu.actions';
import { useCardSupportQuery } from './GameBoardCell/useCardSupportCommands';
import type { useManaCommands } from './GameBoardCell/useManaCommands';
import type { useIncrementCounterFor } from './GameBoardCell/usePlayerCounterCommands';
import {
  altCostManaFromAdvertised,
  fetchAdvertisedAltCosts,
  hasActiveKickerChoice,
  initialKickerChoice,
  kickerManaCostsFromText,
  kickerOptionsFromText,
  kickerParams,
  offersKickerChoice,
  withAdvertisedAltCost,
  type KickerChoice,
  type KickerOptions,
} from './PlayerBoard/kickerOptions';
import {
  EMPTY_MANA_POOL,
  extractCastableCosts,
  type CastableFaceCost,
  type ManaPool,
} from './PlayerBoard/manaPayment';
// Pre-cast synchronous fallback before CastManaDialog opens (and for stock servers lacking Command_PayCost).
// Once CastManaDialog opens, ManaCastGateProvider queries Command_PayCost(preview: true, zone); automated
// stack casts commit payment through Command_PayCost.
import { planManaPayment } from './PlayerBoard/legacyManaPaymentFallback';
import { planHasX } from './PlayerBoard/usePayCost';
import { seatCardMetaFromLookup, type SeatCardMeta } from './PlayerBoard/useSeatCardMetadata';
import { autoTapStepsToSources } from './PlayerBoard/useServerPayCostSession';
import { findCastRestriction, findMovedStackCardId, refusalMark } from './castRestrictionWatcher';
import {
  buildFacePlay,
  castsAsSpell,
  deductCounterResources,
  isCastSourceZone,
  isCastTargetZone,
  readCounterSnapshot,
} from './manaCastGate.helpers';
import type {
  CastRefusal,
  FacePlay,
  GateCardPlayArgs,
  GateCommitFn,
  ManaCastGate,
  PendingCast,
  ServerPayCostOffer,
} from './manaCastGate.types';

export interface UsePreCastGateArgs {
  gameId: number | undefined;
  readOnly: boolean;
  manaCommands: ReturnType<typeof useManaCommands>;
  incrementCounter: ReturnType<typeof useIncrementCounterFor>;
  claimedNoticesRef: RefObject<WeakSet<object>>;
  commanderTaxOf: (playerId: number, cardName: string) => number | undefined;
  offerCastRefusal: (refusal: CastRefusal) => void;
  commitWatchingRestriction: (args: {
    playerId: number;
    cardId: number;
    cardName: string;
    startZone?: string;
    targetZone?: string;
    commit: GateCommitFn;
    play?: FacePlay;
  }) => void;
  setServerPayCost: Dispatch<SetStateAction<ServerPayCostOffer | null>>;
}

/**
 * Evaluates local player cast moves, opens `CastManaDialog` when payment needs player input,
 * and submits cast + payment commands (delegating stack payments to the server via `Command_PayCost`).
 */
export function usePreCastGate({
  gameId,
  readOnly,
  manaCommands,
  incrementCounter,
  claimedNoticesRef,
  commanderTaxOf,
  offerCastRefusal,
  commitWatchingRestriction,
  setServerPayCost,
}: UsePreCastGateArgs) {
  // Off, a cast or activation never pays its cost behind the player's back: it opens the cost dialog instead.
  const payCostsAutomatically = usePreference('payCostsAutomatically');
  const store = useStore<RootState>();
  const mountedRef = useMountedRef();
  const [pending, setPending] = useState<PendingCast | null>(null);
  const metaCacheRef = useRef<Map<string, SeatCardMeta>>(new Map());
  const queryCardSupport = useCardSupportQuery();
  const inFlightRef = useRef<Set<number>>(new Set());

  useEffect(() => {
    setPending(null);
  }, [gameId, readOnly]);

  const deductResources = useCallback(
    (playerId: number, spend: ManaPool, life: number) => {
      if (gameId == null || !incrementCounter) {
        return;
      }
      const countersMap = games.Selectors.getPlayer(store.getState(), gameId, playerId)?.counters;
      deductCounterResources(countersMap, incrementCounter, playerId, spend, life);
    },
    [gameId, store, incrementCounter],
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
      const refusalsBefore = refusalMark(store.getState(), gameId);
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
            refusalsBefore,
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
            const payAuto = (autoKickerOptions: KickerOptions | null) => {
              const firstChoice = initialKickerChoice(autoKickerOptions);
              if (offersKickerChoice(autoKickerOptions)) {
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
                      kickerOptions: autoKickerOptions,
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
    [
      gameId,
      manaCommands,
      store,
      deductResources,
      queryCardSupport,
      commanderTaxOf,
      offerCastRefusal,
      claimedNoticesRef,
      mountedRef,
      setServerPayCost,
    ],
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
  }, [gameId, pendingCardId, pendingCardName, pendingTargetZone, pendingFaceDown, queryCardSupport, mountedRef]);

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
    [gameId, readOnly, store, evaluateWithMeta, mountedRef],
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
      const play = buildFacePlay(current, face, asSpell);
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
        ...(play ? { play } : {}),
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
      const play = buildFacePlay(current, face, asSpell);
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
        sources: autoTapStepsToSources(autoTap.steps),
        kickerOptions: current.kickerOptions,
        kickerChoice,
        x,
        ...(play ? { play } : {}),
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
    const play = buildFacePlay(current, face, asSpell);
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

  const gate = useMemo<ManaCastGate>(
    () => ({ gateMove, gateCardPlay, registerCardMeta }),
    [gateMove, gateCardPlay, registerCardMeta],
  );

  return {
    gate,
    pending,
    confirmPayment,
    autoTapAndCast,
    castFree,
    playLand,
    cancel,
  };
}
