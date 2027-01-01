import { useCallback, useRef } from 'react';

import { games } from '@autotrice/data';
import { ZoneName } from '@autotrice/sockatrice';
import type { MoveCardParams } from '@autotrice/sockatrice/generated';
import { useMountedRef } from '@app/hooks';
import { lookupCard } from '@app/services';
import { useAppSelector } from '@app/store';

import { isTargetingStackLocked } from '../../../hooks/boardInteractionMode';
import { useLocalIdentity } from '../../../hooks/useLocalIdentity';
import { playCardMove } from '../../context-menus/CardContextMenu/handCardMenu.actions';
import { metaForFace } from '../../context-menus/CardContextMenu/castFaces';
import { mayResolveForController, type StackSummaryItem } from '../../TurnBar/stackSummary';
import { isServerAbilityToken, useClientStackResolver } from '../ClientStackResolverContext';
import { useCanActFor } from '../CardVisualStateContext';
import type { useStackCommands } from '../GameBoardCell/useCommanderCommands';
import { seatCardMetaFromLookup, type SeatCardMeta } from '../PlayerBoard/useSeatCardMetadata';
import { isResolveLocked } from './resolveLock';
import { isServerResolvedStackCard, isStackTriggerOffer } from './stackCardKind';
import { resolveOffer } from './stackGroup';

interface UseStackResolveArgs {
  gameId: number | undefined;
  stackCommands: ReturnType<typeof useStackCommands>;
  canActInGame: boolean;
  items: readonly StackSummaryItem[];
  metaByName: ReadonlyMap<string, SeatCardMeta>;
  automateCardEffects: boolean;
}

/** Who may resolve each stack object, and what Resolve and Decline send. */
export function useStackResolve({
  gameId,
  stackCommands,
  canActInGame,
  items,
  metaByName,
  automateCardEffects,
}: UseStackResolveArgs) {
  const { tryResolveStackCard } = useClientStackResolver();
  const canActFor = useCanActFor();
  const { localPlayerId, isJudge } = useLocalIdentity();
  const mountedRef = useMountedRef();
  const resolveLookupsRef = useRef(new Set<string>());
  const stackOrder = useAppSelector((state) =>
    gameId != null ? games.Selectors.getStackOrder(state, gameId) : undefined,
  );
  // The server refuses an opponent's resolve, without a word, while anybody has a question to answer.
  const serverPrompt = useAppSelector((state) =>
    gameId != null ? games.Selectors.getServerPrompt(state, gameId)?.prompt : undefined,
  );
  const questionOpen = serverPrompt != null;

  const resolvesForController = useCallback(
    (item: StackSummaryItem) => automateCardEffects && mayResolveForController(item, localPlayerId),
    [automateCardEffects, localPlayerId],
  );
  // With automation on, the server resolves only the top of the stack, a card it isn't tracking, or one of the
  // player's triggers with nothing but their own triggers above it (CR 603.3b); a judge is exempt.
  const isNextToResolve = useCallback(
    (item: StackSummaryItem) => {
      if (!automateCardEffects || isJudge
        || !stackOrder?.some((ref) => ref.playerId === item.playerId && ref.cardId === item.cardId)) {
        return true;
      }
      // An effect waiting on an answer resolves wherever it sits. The server also wants own triggers to have been put on
      // the stack together; that isn't on the wire, so Resolve stays and the server's refusal shows in the game log.
      if (serverPrompt?.casterPlayerId === item.playerId && serverPrompt.sourceCardId === item.cardId) {
        return true;
      }
      const above = items.slice(items.findIndex((i) => i.key === item.key));
      return above.length === 1 || (item.playerId === localPlayerId
        && above.every((i) => i.playerId === item.playerId && isStackTriggerOffer(i.card)));
    },
    [automateCardEffects, isJudge, items, stackOrder, localPlayerId, serverPrompt],
  );
  const canResolveItem = useCallback(
    (item: StackSummaryItem) => (canActFor(item.playerId) || resolvesForController(item)) && isNextToResolve(item),
    [canActFor, resolvesForController, isNextToResolve],
  );

  const resolveItem = useCallback(async (item: StackSummaryItem, count?: number) => {
    if (gameId == null || !stackCommands || !canActInGame || !canResolveItem(item)
      || isTargetingStackLocked(gameId) || isResolveLocked(gameId)) {
      return;
    }
    if (resolvesForController(item)) {
      if (questionOpen) {
        return;
      }
      stackCommands.resolveCard(item.cardId, count, resolveOffer(item.card, item.playerId));
      return;
    }
    let meta = metaByName.get(item.card.name);
    if (!meta && item.card.name) {
      // A second press during the lookup would send its own request once the lookup is done.
      const lookupKey = `${item.key}:${count ?? 1}`;
      if (resolveLookupsRef.current.has(lookupKey)) {
        return;
      }
      resolveLookupsRef.current.add(lookupKey);
      try {
        meta = seatCardMetaFromLookup(await lookupCard(item.card.name));
      } finally {
        resolveLookupsRef.current.delete(lookupKey);
      }
      // Something new may have gone onto the stack during the lookup.
      if (!mountedRef.current || isResolveLocked(gameId)) {
        return;
      }
    }
    const isTriggerOffer = isStackTriggerOffer(item.card);
    // An activated ability carries its source's name, so the source's card data would call it a permanent; it is
    // never one: the server resolves it (webatrice #120), it is never played onto the battlefield.
    const isAbility = isTriggerOffer || isServerAbilityToken(item.card);
    const judgeTargetId = isJudge && item.playerId !== localPlayerId ? item.playerId : undefined;
    if (item.playerId === localPlayerId && judgeTargetId == null && !isAbility) {
      const handled = tryResolveStackCard(
        {
          id: String(item.cardId),
          name: item.card.name,
          scryfallId: item.card.scryfallId ?? '',
          annotation: item.card.annotation,
          ...(item.card.activeFace ? { activeFace: item.card.activeFace } : {}),
        },
        metaForFace(meta, item.card.activeFace, item.card.name),
      );
      if (handled) {
        return;
      }
    }
    if (automateCardEffects && isServerResolvedStackCard(item.card, meta) && !item.card.faceDown && judgeTargetId == null) {
      stackCommands.resolveCard(item.cardId, count, resolveOffer(item.card));
      return;
    }
    const play = playCardMove(item.cardId, meta, {
      faceDown: Boolean(item.card.faceDown),
      fromStack: true,
      activeFace: item.card.activeFace,
      cardName: item.card.name,
    });
    const cardEntry = typeof play.card === 'number'
      ? { cardId: play.card }
      : {
        cardId: play.card.id,
        ...(play.card.faceDown ? { faceDown: true } : {}),
        ...(play.card.pt ? { pt: play.card.pt } : {}),
        ...(play.card.tapped ? { tapped: true } : {}),
      };
    const params = {
      startPlayerId: item.playerId,
      startZone: ZoneName.STACK,
      cardsToMove: { card: [cardEntry] },
      targetPlayerId: item.playerId,
      targetZone: play.to.zone,
      x: -1,
      y: play.to.row ?? 0,
      isReversed: false,
    } as MoveCardParams;
    stackCommands.moveCard(params, judgeTargetId);
  }, [
    gameId, stackCommands, tryResolveStackCard, canActInGame, canResolveItem, resolvesForController, metaByName, isJudge,
    localPlayerId, automateCardEffects, questionOpen, mountedRef,
  ]);

  const declineItem = useCallback((item: StackSummaryItem) => {
    if (gameId == null || !stackCommands || !canActInGame || !canActFor(item.playerId)) {
      return;
    }
    // The server destroys a trigger offer that leaves the stack, so declining is a move off it.
    stackCommands.moveCard({
      startPlayerId: item.playerId,
      startZone: ZoneName.STACK,
      cardsToMove: { card: [{ cardId: item.cardId }] },
      targetPlayerId: item.playerId,
      targetZone: ZoneName.GRAVE,
      x: -1,
      y: 0,
      isReversed: false,
    } as MoveCardParams);
  }, [gameId, stackCommands, canActInGame, canActFor]);

  return { resolvesForController, isNextToResolve, canResolveItem, resolveItem, declineItem, questionOpen };
}
