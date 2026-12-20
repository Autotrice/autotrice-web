import { useWebClient } from '@autotrice/data/react';
import { games } from '@autotrice/data';
import { useStore } from 'react-redux';
import { useAppDispatch, useAppSelector, type RootState } from '@app/store';
import { useTranslation } from 'react-i18next';
import { useGameAffordances } from '../../hooks/useGameAffordances';
import { useGameCommandFeedback } from '../../hooks/useGameCommandFeedback';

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
  const { t } = useTranslation();
  const { reportRefused } = useGameCommandFeedback(webClient);
  const dispatch = useAppDispatch();
  const store = useStore<RootState>();
  const { isParticipant } = useGameAffordances(gameId);
  const mask = useAppSelector((state) => (gameId != null ? games.Selectors.getPhaseStops(state, gameId) : 0));

  const toggle = (phase: number) => {
    if (!isParticipant || gameId == null) {
      return;
    }
    const previous = games.Selectors.getPhaseStops(store.getState(), gameId);
    // `>>> 0` keeps the mask an unsigned 32-bit value, as the wire field is a uint32.
    const next = (previous ^ (1 << phase)) >>> 0;
    dispatch(games.Actions.gameInfoUpdated({ gameId, phaseStops: next }));
    webClient.request.game.setPhaseStops(gameId, { phaseMask: next }, {
      onError: (code) => {
        reportRefused(code, t('GameNoticeHost.action.setPhaseStops'));
        dispatch(games.Actions.gameInfoUpdated({ gameId, phaseStops: previous }));
      },
    });
  };

  return {
    mask,
    canSet: isParticipant,
    isStop: (phase) => (mask & (1 << phase)) !== 0,
    toggle,
  };
}
