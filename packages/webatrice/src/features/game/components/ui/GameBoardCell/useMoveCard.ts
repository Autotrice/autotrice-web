import { useMemo } from 'react';
import { useStore } from 'react-redux';

import { games, type ZoneEntry } from '@autotrice/data';
import { useWebClient } from '@autotrice/data/react';
import { ZoneName } from '@autotrice/sockatrice';
import {
  Command_MoveCard_Intent,
  Event_GameLogNotice_NoticeType,
  Response_ResponseCode,
  type MoveCardParams,
} from '@autotrice/sockatrice/generated';
import { useAppDispatch, type RootState } from '@app/store';
import { tableRowToGridY } from '../../battlefield/Battlefield/cardPlacement';
import { withActiveFace } from '../../context-menus/CardContextMenu/castFaces';
import { useManaCastGate, type FacePlay, type ManaCastGate, type MoveCommitCallbacks } from '../ManaCastGateContext';
import { queueOwnFlight } from '../CardFlights/cardFlightStore';
import { isSpecialActionIntent } from '../../../utils/specialActions';
import { COMMAND_ZONE } from './useCommanderCommands';
import { useGameCommandFailure } from '../../../hooks/useGameCommandFailure';

/**
 * The move with its single card played as @p play's face. A land face is the turn's land play: it goes onto the
 * battlefield (land row) even when the move was aimed at the stack. An instant or sorcery face is the reverse: it is
 * cast onto the stack even when the move was aimed at the battlefield.
 */
export function moveAsFace(params: MoveCardParams, play: FacePlay | undefined): MoveCardParams {
  const cards = params.cardsToMove?.card ?? [];
  if (!play || cards.length !== 1) {
    return params;
  }
  const moved = withActiveFace(params, play.activeFace);
  if (play.asLand && params.targetZone !== ZoneName.TABLE) {
    return { ...moved, targetZone: ZoneName.TABLE, x: 0, y: tableRowToGridY(0) };
  }
  if (play.asSpell && params.targetZone === ZoneName.TABLE) {
    const { cardId } = cards[0];
    return {
      ...params,
      cardsToMove: { ...params.cardsToMove, card: [{ cardId, activeFace: play.activeFace }] },
      // A spell goes onto its caster's stack, also when it was dropped on another player's battlefield.
      targetPlayerId: params.startPlayerId,
      targetZone: ZoneName.STACK,
      x: -1,
      y: 0,
    } as MoveCardParams;
  }
  return moved;
}

/**
 * A card played from the command zone straight onto its owner's battlefield is cast, so the server raises a commander's
 * tax. Played as a land it isn't cast. Putting it there without casting it goes through `useMoveCard(gameId, null)`.
 */
export function asCastFromCommandZone(params: MoveCardParams, play?: FacePlay): MoveCardParams {
  return params.intent === undefined
    && params.startZone === COMMAND_ZONE
    && params.targetZone === ZoneName.TABLE
    && params.startPlayerId === params.targetPlayerId
    && !play?.asLand
    ? { ...params, intent: Command_MoveCard_Intent.CAST }
    : params;
}

export function resolveBattlefieldDropX(params: MoveCardParams, targetBattlefield: ZoneEntry): number {
  const x = params.x ?? 0;
  if (x < 0) {
    return x;
  }
  const requestedCol = Math.floor(x / 3);
  const row = params.y;
  const excludeIds = new Set((params.cardsToMove?.card ?? []).map((c) => c.cardId));
  const sameZoneSource = params.startPlayerId === params.targetPlayerId && params.startZone === ZoneName.TABLE;
  const occupiedByCol = new Map<number, Set<number>>();
  for (const id of targetBattlefield.order) {
    if (sameZoneSource && excludeIds.has(id)) {
      continue;
    }
    const c = targetBattlefield.byId[id];
    if (!c || c.y !== row) {
      continue;
    }
    const col = Math.floor(c.x / 3);
    let slots = occupiedByCol.get(col);
    if (!slots) {
      slots = new Set();
      occupiedByCol.set(col, slots);
    }
    slots.add(c.x % 3);
  }
  const freeSubSlotAt = (col: number): number | null => {
    const slots = occupiedByCol.get(col);
    if (!slots) {
      return 0;
    }
    for (let sub = 0; sub < 3; sub++) {
      if (!slots.has(sub)) {
        return sub;
      }
    }
    return null;
  };
  const requestedFree = freeSubSlotAt(requestedCol);
  if (requestedFree != null) {
    return requestedCol * 3 + requestedFree;
  }
  for (let step = 1; step < 32; step++) {
    for (const dir of [1, -1]) {
      const col = requestedCol + step * dir;
      if (col < 0) {
        continue;
      }
      const free = freeSubSlotAt(col);
      if (free != null) {
        return col * 3 + free;
      }
    }
  }
  return requestedCol * 3;
}

export function useMoveCard(
  gameId: number | undefined,
  gateOverride?: ManaCastGate | null,
): ((params: MoveCardParams) => void) | undefined {
  const webClient = useWebClient();
  const dispatch = useAppDispatch();
  const store = useStore<RootState>();
  const contextGate = useManaCastGate();
  const manaCastGate = gateOverride !== undefined ? gateOverride : contextGate;
  const reportFailure = useGameCommandFailure();

  return useMemo(() => {
    if (gameId == null) {
      return undefined;
    }
    const game = webClient.request.game;

    const commitMove = (baseParams: MoveCardParams, callbacks?: MoveCommitCallbacks) => {
      if (isSpecialActionIntent(baseParams.intent)) {
        // The server decides whether the action applies: nothing moves until it says yes, and a refusal comes with a
        // notice that says why. Only a failure without one needs a message of its own.
        const refusalsBefore = games.Selectors.getRefusalSeq(store.getState(), gameId);
        game.moveCard(gameId, baseParams, undefined, {
          onError: (responseCode, _raw, failure) => {
            const explained = games.Selectors.getRefusalsSince(store.getState(), gameId, refusalsBefore)
              .some((refusal) => refusal.noticeType === Event_GameLogNotice_NoticeType.RESOLVE_REFUSED);
            if (failure || responseCode !== Response_ResponseCode.RespContextError || !explained) {
              reportFailure(failure, responseCode);
            }
          },
        });
        return;
      }
      let params = baseParams;
      if (baseParams.targetZone === ZoneName.TABLE) {
        const targetBattlefield = games.Selectors.getZone(
          store.getState(),
          gameId,
          baseParams.targetPlayerId,
          ZoneName.TABLE,
        );
        if (targetBattlefield) {
          params = { ...baseParams, x: resolveBattlefieldDropX(baseParams, targetBattlefield) };
        }
      }

      const { startPlayerId, startZone, cardsToMove, targetPlayerId, targetZone, x, y } = params;

      const cardIdsFromParams = cardsToMove?.card ?? [];
      const isHiddenSource = startZone === ZoneName.DECK || startZone === ZoneName.SIDEBOARD;
      const sendPassthrough = () => {
        if (callbacks) {
          game.moveCard(gameId, params, undefined, {
            ...(callbacks.onSuccess ? { onSuccess: callbacks.onSuccess } : {}),
            ...(callbacks.onError ? { onError: () => callbacks.onError?.() } : {}),
          });
        } else {
          game.moveCard(gameId, params);
        }
      };
      if (isHiddenSource || cardIdsFromParams.length !== 1) {
        sendPassthrough();
        return;
      }

      const cardId = cardIdsFromParams[0].cardId;
      const sourceZoneEntry = games.Selectors.getZone(store.getState(), gameId, startPlayerId, startZone);
      const sourceCard = sourceZoneEntry?.byId[cardId];
      const sourceIndex = sourceZoneEntry?.order.indexOf(cardId) ?? -1;
      if (!sourceCard || sourceIndex < 0) {
        sendPassthrough();
        return;
      }

      const leavingBattlefield = startZone === ZoneName.TABLE && targetZone !== ZoneName.TABLE;
      if (sourceCard.destroyOnZoneChange && leavingBattlefield) {
        sendPassthrough();
        return;
      }

      const sameZone = startPlayerId === targetPlayerId && startZone === targetZone;
      const isPositionalReorderZone =
        targetZone === ZoneName.HAND
        || targetZone === ZoneName.STACK
        || targetZone === ZoneName.GRAVE
        || targetZone === ZoneName.EXILE;

      // FREEFORM: a battlefield move carries the card's free position; any other move clears it, as the server does.
      const moved = cardIdsFromParams[0];
      const free = targetZone === ZoneName.TABLE && moved.freeX != null && moved.freeY != null
        ? { freeX: moved.freeX, freeY: moved.freeY }
        : { freeX: -1, freeY: -1 };
      const activeFace = games.activeFaceAfterMove(sourceCard, startZone, targetZone);
      const optimisticCard = leavingBattlefield
        ? {
          ...sourceCard,
          activeFace,
          x, y,
          tapped: false,
          attacking: false,
          doesntUntap: false,
          ...(moved.faceDown ? { faceDown: true } : {}),
          pt: '',
          color: '',
          annotation: targetZone === ZoneName.STACK ? sourceCard.annotation : '',
          counterList: [],
          eotBuffs: '',
          mana: undefined,
          grantedKeywords: [],
          goadedBy: [],
          mustAttack: false,
          ...free,
        }
        : {
          ...sourceCard, activeFace, x, y, ...(moved.faceDown ? { faceDown: true } : {}), ...free,
          // The server clears the mana summary under the old player and id, which can arrive after the move.
          ...(moved.faceDown || startPlayerId !== targetPlayerId ? { mana: undefined } : {}),
        };
      const opKey = games.moveOpKey(gameId, startPlayerId, cardId);

      if (sameZone && isPositionalReorderZone) {
        dispatch(games.Actions.cardMovedInSameZone({
          gameId,
          playerId: startPlayerId,
          zoneName: startZone,
          cardId,
          toIndex: x,
          card: optimisticCard,
        }));
        games.beginOptimistic(opKey, () => {
          dispatch(games.Actions.cardMovedInSameZone({
            gameId,
            playerId: startPlayerId,
            zoneName: startZone,
            cardId,
            toIndex: sourceIndex,
            card: sourceCard,
          }));
        });
      } else {
        queueOwnFlight(gameId, {
          startPlayerId,
          startZone,
          cardId,
          targetPlayerId,
          targetZone,
          newCardId: -1,
          name: sourceCard.name,
          providerId: sourceCard.providerId,
          faceDown: Boolean(optimisticCard.faceDown),
        });
        dispatch(games.Actions.cardMovedBetweenZones({
          gameId,
          fromPlayerId: startPlayerId,
          fromZone: startZone,
          fromCardId: cardId,
          toPlayerId: targetPlayerId,
          toZone: targetZone,
          card: optimisticCard,
        }));
        games.beginOptimistic(opKey, () => {
          dispatch(games.Actions.cardMovedBetweenZones({
            gameId,
            fromPlayerId: targetPlayerId,
            fromZone: targetZone,
            fromCardId: cardId,
            toPlayerId: startPlayerId,
            toZone: startZone,
            card: sourceCard,
          }));
        });
      }

      game.moveCard(gameId, params, undefined, {
        ...(callbacks?.onSuccess ? { onSuccess: callbacks.onSuccess } : {}),
        onError: (responseCode, _raw, failure) => {
          reportFailure(failure, responseCode);
          games.rollbackOptimistic(opKey);
          callbacks?.onError?.();
        },
      });
    };

    return (baseParams: MoveCardParams) => {
      if (manaCastGate) {
        manaCastGate.gateMove(
          baseParams,
          (callbacks, play) => commitMove(asCastFromCommandZone(moveAsFace(baseParams, play), play), callbacks),
        );
      } else {
        // No gate given (null): the card is put there, not played. No gate around the seat: still a play.
        commitMove(gateOverride === null ? baseParams : asCastFromCommandZone(baseParams));
      }
    };
  }, [gameId, webClient, dispatch, store, manaCastGate, gateOverride, reportFailure]);
}
