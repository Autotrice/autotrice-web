import { useCallback } from 'react';
import { useWebClient } from '@autotrice/data/react';

export type DeleteArrowFn = (gameId: number, arrowId: number) => void;

/** Command port for deleting a single arrow by id. */
export function useArrowDeleteCommands(): DeleteArrowFn {
  const webClient = useWebClient();
  return useCallback<DeleteArrowFn>(
    (gameId, arrowId) => {
      webClient.request.game.deleteArrow(gameId, { arrowId });
    },
    [webClient],
  );
}
