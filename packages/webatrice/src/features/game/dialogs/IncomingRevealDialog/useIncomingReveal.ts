import { useCallback, useMemo } from 'react';

import { games } from '@autotrice/data';
import { useAppDispatch, useAppSelector } from '@app/store';

import { useGameActionsLocked } from '../../components/ui/GameReadOnlyContext';

type HandCard = { id: string; name: string; scryfallId: string };

export function useIncomingReveal() {
  const reveal = useAppSelector(games.Selectors.getIncomingReveal);
  const waiting = useAppSelector(games.Selectors.getWaitingReveals);
  const dispatch = useAppDispatch();
  const gameReadOnly = useGameActionsLocked(reveal?.gameId);
  const readOnly = gameReadOnly || !reveal?.grantWriteAccess;

  const sourceName = useAppSelector((state) =>
    reveal
      ? games.Selectors.getPlayer(state, reveal.gameId, reveal.sourceOwnerId)?.properties.userInfo?.name
      : undefined,
  );

  // A reveal shows what was revealed until the window is closed, even when the cards have moved or the library was
  // shuffled since. Only a lent zone follows the live view: its cards can be moved, so their positions must be right.
  const keepsCopy = reveal != null && !reveal.grantWriteAccess;
  const liveCards = useAppSelector((state) =>
    reveal && !keepsCopy
      ? games.Selectors.getRevealedCards(state, reveal.gameId, reveal.sourceOwnerId, reveal.zoneName)
      : undefined,
  );
  const cards = useMemo<HandCard[]>(
    // A kept copy is numbered by its place in the window, never by the id or position of the real card.
    () => (keepsCopy ? reveal.cards : liveCards ?? [])
      .map((c, i) => ({ id: String(keepsCopy ? i : c.id ?? i), name: c.name, scryfallId: c.providerId })),
    [keepsCopy, reveal, liveCards],
  );

  const localPlayerId = useAppSelector((state) =>
    reveal ? games.Selectors.getLocalPlayerId(state, reveal.gameId) : undefined,
  );
  const isSpectator = useAppSelector((state) => (reveal ? games.Selectors.isSpectator(state, reveal.gameId) : false));

  const canDragLent =
    reveal != null &&
    !readOnly &&
    localPlayerId != null &&
    !isSpectator &&
    reveal.sourceOwnerId !== localPlayerId;

  const dismiss = useCallback((all: boolean) => {
    const closed = reveal ? [reveal, ...(all ? waiting : [])] : [];
    const stillOpen = all ? [] : waiting;
    for (const { gameId, sourceOwnerId, zoneName } of closed) {
      // A lent zone that still waits lists the live view.
      const isLentOpen = stillOpen.some((other) => other.grantWriteAccess && other.gameId === gameId
        && other.sourceOwnerId === sourceOwnerId && other.zoneName === zoneName);
      if (!isLentOpen) {
        dispatch(games.Actions.zoneViewCleared({ gameId, playerId: sourceOwnerId, zoneName }));
      }
    }
    dispatch(games.Actions.incomingRevealDismissed({ all }));
  }, [dispatch, reveal, waiting]);
  const close = useCallback(() => dismiss(false), [dismiss]);
  const closeAll = useCallback(() => dismiss(true), [dismiss]);

  return { reveal, waitingCount: waiting.length, closeAll, sourceName, cards, keepsCopy, localPlayerId, canDragLent, readOnly, close };
}
