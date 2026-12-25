import { useMemo } from 'react';

import { useWebClient } from '@autotrice/data/react';

import { useGameCommandFailure } from '../../../hooks/useGameCommandFailure';
import { useGameId } from '../GameIdContext';

export interface HandSizeCommands {
  /** Overrides the server's cleanup hand-size hold: keep the hand as it is and let the turn pass. */
  keepHandSize: (onRefused?: () => void) => void;
}

/** Command port for the hand-size hold pop-up in the current game. */
export function useHandSizeCommands(): HandSizeCommands | undefined {
  const gameId = useGameId();
  const webClient = useWebClient();
  const reportFailure = useGameCommandFailure();
  return useMemo(() => {
    if (gameId == null) {
      return undefined;
    }
    return {
      keepHandSize: (onRefused) => webClient.request.game.keepHandSize(gameId, {
        onError: (code, _raw, failure) => {
          reportFailure(failure, code);
          onRefused?.();
        },
      }),
    };
  }, [gameId, webClient, reportFailure]);
}
