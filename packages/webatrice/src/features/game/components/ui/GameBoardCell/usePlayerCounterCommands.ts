import { useMemo } from 'react';
import { useStore } from 'react-redux';
import { create } from '@bufbuild/protobuf';

import { games } from '@autotrice/data';
import { useWebClient } from '@autotrice/data/react';
import { ZoneName } from '@autotrice/sockatrice';
import { Event_SetCounterSchema } from '@autotrice/sockatrice/generated';
import { useAppDispatch, type RootState } from '@app/store';

import { useGameId } from '../GameIdContext';
import { useGameCommandFailure } from '../../../hooks/useGameCommandFailure';
import type { PlayerCounterCommands } from '../PlayerBoard/playerBoard.types';

/**
 * Counter-increment command port usable above `GameIdProvider` (e.g. from `useGame` / `ManaCastGateContext`).
 * Optimistically updates Redux and rolls back on server error.
 */
export function useIncrementCounterFor(
  gameId: number | undefined,
): ((playerId: number, counterId: number, delta: number) => void) | undefined {
  const webClient = useWebClient();
  const dispatch = useAppDispatch();
  const store = useStore<RootState>();
  const reportFailure = useGameCommandFailure();

  return useMemo(() => {
    if (gameId == null) {
      return undefined;
    }
    const game = webClient.request.game;
    const applyCounter = (playerId: number, counterId: number, value: number) =>
      dispatch(games.Actions.counterSet({
        gameId,
        playerId,
        data: create(Event_SetCounterSchema, { counterId, value }),
      }));

    return (playerId: number, counterId: number, delta: number) => {
      if (delta === 0) {
        return;
      }
      const previousValue = store.getState().games.games[gameId]?.players[playerId]?.counters[counterId]?.count ?? 0;
      const nextValue = Math.max(0, previousValue + delta);
      const appliedDelta = nextValue - previousValue;
      if (appliedDelta === 0) {
        return;
      }
      applyCounter(playerId, counterId, nextValue);
      game.incCounter(gameId, { counterId, delta: appliedDelta }, {
        onError: (code, _raw, failure) => {
          reportFailure(failure, code);
          applyCounter(playerId, counterId, previousValue);
        },
      });
    };
  }, [gameId, webClient, dispatch, store, reportFailure]);
}

export function usePlayerCounterCommands(playerId: number): PlayerCounterCommands | undefined {
  const gameId = useGameId();
  const webClient = useWebClient();
  const dispatch = useAppDispatch();
  const store = useStore<RootState>();
  const reportFailure = useGameCommandFailure();

  return useMemo(() => {
    if (gameId == null) {
      return undefined;
    }
    const game = webClient.request.game;
    const applyCounter = (counterId: number, value: number) =>
      dispatch(games.Actions.counterSet({
        gameId,
        playerId,
        data: create(Event_SetCounterSchema, { counterId, value }),
      }));
    const currentCount = (counterId: number) =>
      store.getState().games.games[gameId]?.players[playerId]?.counters[counterId]?.count ?? 0;

    return {
      increment: (counterId, delta) => {
        const previousValue = currentCount(counterId);
        applyCounter(counterId, previousValue + delta);
        game.incCounter(gameId, { counterId, delta }, {
          onError: (code, _raw, failure) => {
            reportFailure(failure, code);
            applyCounter(counterId, previousValue);
          },
        });
      },
      set: (counterId, value) => {
        const previousValue = currentCount(counterId);
        applyCounter(counterId, value);
        game.setCounter(gameId, { counterId, value }, {
          onError: (code, _raw, failure) => {
            reportFailure(failure, code);
            applyCounter(counterId, previousValue);
          },
        });
      },
      setCardCounters: (entries) => {
        if (entries.length === 0) {
          return;
        }
        game.bulkSetCardCounterEntries(
          gameId,
          entries.map((e) => ({
            ownerPlayerId: playerId,
            zone: ZoneName.TABLE,
            cardId: e.cardId,
            counterId: e.counterId,
            counterValue: e.value,
          })),
        );
      },
      flipCoin: () => {
        game.rollDie(gameId, { sides: 2, count: 1 });
      },
    };
  }, [gameId, webClient, dispatch, store, playerId, reportFailure]);
}
