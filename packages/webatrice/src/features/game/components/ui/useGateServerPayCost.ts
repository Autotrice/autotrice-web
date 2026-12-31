import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { useStore } from 'react-redux';
import type { GameCommands } from '@autotrice/sockatrice';
import { useMountedRef } from '@app/hooks';
import type { RootState } from '@app/store';
import type { useManaCommands } from './GameBoardCell/useManaCommands';
import { kickerParams, type KickerChoice } from './PlayerBoard/kickerOptions';
import { planHasX } from './PlayerBoard/usePayCost';
import { autoTapStepsToSources, useServerPayCostSession } from './PlayerBoard/useServerPayCostSession';
import { findCastRestriction, lastMessage } from './castRestrictionWatcher';
import type { CastRefusal, ServerPayCostOffer } from './manaCastGate.types';

export interface UseGateServerPayCostArgs {
  gameId: number | undefined;
  readOnly: boolean;
  manaCommands: ReturnType<typeof useManaCommands>;
  claimedNoticesRef: RefObject<WeakSet<object>>;
  offerCastRefusal: (refusal: CastRefusal) => void;
}

/**
 * Manages the post-move server `PayCostDialog` offer inside `useManaCastGateController`,
 * delegating preview sequence guarding and excluded-source tracking to `useServerPayCostSession`.
 */
export function useGateServerPayCost({
  gameId,
  readOnly,
  manaCommands,
  claimedNoticesRef,
  offerCastRefusal,
}: UseGateServerPayCostArgs) {
  const store = useStore<RootState>();
  const mountedRef = useMountedRef();
  const [serverPayCost, setServerPayCost] = useState<ServerPayCostOffer | null>(null);
  // One payment command per answer: a double click must not send the same pay_cost twice.
  const serverPayInFlightRef = useRef(false);

  const session = useServerPayCostSession({
    commands: manaCommands,
    ownerTag: 'mana-cast-gate-server',
    sessionKey: serverPayCost?.cardId ?? null,
  });
  const {
    previewInFlight: serverPreviewInFlight,
    excludedSourceIds: serverExcludedSourceIds,
    toggleSourceExcluded,
    clearExcludedSources,
    repreview,
    invalidatePreview,
    reset: resetSession,
  } = session;

  useEffect(() => {
    resetSession();
    setServerPayCost(null);
  }, [gameId, readOnly, resetSession]);

  const clearServerPayCostForCard = useCallback((cardId: number) => {
    setServerPayCost((prev) => (prev && prev.cardId === cardId ? null : prev));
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
      invalidatePreview();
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
    [
      gameId,
      store,
      manaCommands,
      serverPayCost,
      invalidatePreview,
      mountedRef,
      claimedNoticesRef,
      offerCastRefusal,
      afterServerPayCost,
    ],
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
        sources: autoTapStepsToSources(autoTap.steps),
      });
    },
    [sendServerPayment],
  );

  const chooseServerKicker = useCallback(
    (choice: KickerChoice) => {
      if (!manaCommands || !serverPayCost) {
        return;
      }
      const { cardId, hasX, x } = serverPayCost;
      const sendX = hasX === true && x != null;
      setServerPayCost((prev) => (prev ? { ...prev, kickerChoice: choice } : prev));
      repreview(
        {
          cardId,
          ...kickerParams(choice),
          ...(sendX ? { x } : {}),
          ...(serverExcludedSourceIds.length > 0 ? { excludedSourceIds: [...serverExcludedSourceIds] } : {}),
        },
        (result) => {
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
    [manaCommands, serverPayCost, serverExcludedSourceIds, repreview],
  );

  const chooseServerPayCostX = useCallback(
    (x: number) => {
      if (!manaCommands || !serverPayCost) {
        return;
      }
      const snapshot = serverPayCost;
      setServerPayCost({ ...snapshot, x });
      repreview(
        {
          cardId: snapshot.cardId,
          ...kickerParams(snapshot.kickerChoice),
          x,
          ...(serverExcludedSourceIds.length > 0 ? { excludedSourceIds: [...serverExcludedSourceIds] } : {}),
        },
        (result) => {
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
    [manaCommands, serverPayCost, serverExcludedSourceIds, repreview],
  );

  const repreviewServerPlan = useCallback(
    (excluded: readonly number[]) => {
      if (!manaCommands || !serverPayCost) {
        return;
      }
      const { cardId, kickerChoice, hasX, x } = serverPayCost;
      const sendX = hasX === true && x != null;
      repreview(
        {
          cardId,
          ...kickerParams(kickerChoice),
          ...(sendX ? { x } : {}),
          ...(excluded.length > 0 ? { excludedSourceIds: [...excluded] } : {}),
        },
        (result) => {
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
    [manaCommands, serverPayCost, repreview],
  );

  const refreshServerPayCost = useCallback(() => {
    repreviewServerPlan(serverExcludedSourceIds);
  }, [repreviewServerPlan, serverExcludedSourceIds]);

  const toggleServerExcludeSource = useCallback(
    (cardId: number) => {
      const nextExcluded = toggleSourceExcluded(cardId);
      repreviewServerPlan(nextExcluded);
    },
    [toggleSourceExcluded, repreviewServerPlan],
  );

  const clearServerExcludedSources = useCallback(() => {
    const nextExcluded = clearExcludedSources();
    repreviewServerPlan(nextExcluded);
  }, [clearExcludedSources, repreviewServerPlan]);

  const dismissServerPayCost = useCallback(() => {
    resetSession();
    setServerPayCost(null);
  }, [resetSession]);

  return {
    serverPayCost,
    setServerPayCost,
    clearServerPayCostForCard,
    serverPreviewInFlight,
    serverExcludedSourceIds,
    confirmServerPayCost,
    confirmServerAutoTap,
    toggleServerExcludeSource,
    clearServerExcludedSources,
    chooseServerKicker,
    chooseServerPayCostX,
    refreshServerPayCost,
    dismissServerPayCost,
  };
}
