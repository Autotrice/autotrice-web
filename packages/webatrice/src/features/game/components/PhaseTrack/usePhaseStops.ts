import { useWebClient } from '@autotrice/data/react';
import { games } from '@autotrice/data';
import { useEffect, useRef } from 'react';
import { useStore } from 'react-redux';
import { useAppDispatch, useAppSelector, type RootState } from '@app/store';
import { usePreference, useSettings } from '@app/hooks';
import { useGameAffordances } from '../../hooks/useGameAffordances';
import { useGameCommandFailure } from '../../hooks/useGameCommandFailure';
import { useTurnControl } from '../../hooks/useTurnControl';

export interface PhaseStops {
  /** Bitmask of the local player's stops (bit n = phase n), read from the server snapshot. */
  mask: number;
  /** Only seated players in a live game set stops; spectators and replays only look. */
  canSet: boolean;
  isStop: (phase: number) => boolean;
  toggle: (phase: number) => void;
}

/**
 * The local player's phase stops. The set lives on the server and comes back in gameStateChanged, so it
 * survives a reconnect. A toggle shows at once and is rolled back if the server refuses the command.
 * Stops never gate advancing: they only ask the server for a PHASE_STOP notice.
 */
export function usePhaseStops(gameId: number | undefined): PhaseStops {
  const webClient = useWebClient();
  const dispatch = useAppDispatch();
  const store = useStore<RootState>();
  const { isParticipant } = useGameAffordances(gameId);
  // Phase stops are each player's own preference: never set them for the player whose turn the user controls.
  const { actingAsControlled } = useTurnControl(gameId);
  const canSet = isParticipant && !actingAsControlled;
  const reportFailure = useGameCommandFailure();
  const mask = useAppSelector((state) => (gameId != null ? games.Selectors.getPhaseStops(state, gameId) : 0));
  const { update } = useSettings();
  const savedMask = usePreference('phaseStopsMask') ?? null;
  const restoredFor = useRef<number | null>(null);

  // Stops are kept per game on the server, so a fresh join starts with none. Send the saved set once per game.
  useEffect(() => {
    if (!canSet || gameId == null || savedMask == null || restoredFor.current === gameId) {
      return;
    }
    restoredFor.current = gameId;
    const serverMask = games.Selectors.getPhaseStops(store.getState(), gameId);
    if (savedMask !== serverMask) {
      dispatch(games.Actions.gameInfoUpdated({ gameId, phaseStops: savedMask }));
      webClient.request.game.setPhaseStops(gameId, { phaseMask: savedMask }, {
        onError: () => {
          dispatch(games.Actions.gameInfoUpdated({ gameId, phaseStops: serverMask }));
        },
      });
    }
  }, [canSet, gameId, savedMask, store, dispatch, webClient]);

  const toggle = (phase: number) => {
    if (!canSet || gameId == null) {
      return;
    }
    const previous = games.Selectors.getPhaseStops(store.getState(), gameId);
    // `>>> 0` keeps the mask an unsigned 32-bit value, as the wire field is a uint32.
    const next = (previous ^ (1 << phase)) >>> 0;
    dispatch(games.Actions.gameInfoUpdated({ gameId, phaseStops: next }));
    webClient.request.game.setPhaseStops(gameId, { phaseMask: next }, {
      onSuccess: () => {
        void update({ phaseStopsMask: next });
      },
      onError: (code, _raw, failure) => {
        reportFailure(failure, code);
        dispatch(games.Actions.gameInfoUpdated({ gameId, phaseStops: previous }));
      },
    });
  };

  return {
    mask,
    canSet,
    isStop: (phase) => (mask & (1 << phase)) !== 0,
    toggle,
  };
}
