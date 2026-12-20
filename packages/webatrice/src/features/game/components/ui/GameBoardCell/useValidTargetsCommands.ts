import { useCallback } from 'react';
import { useWebClient } from '@autotrice/data/react';
import type { Response_ValidTargets } from '@autotrice/sockatrice/generated';

export type QueryValidTargetsFn = (
  gameId: number,
  params: { cardId: number; zone: string },
  onResponse: (resp: Response_ValidTargets) => void,
  onError: () => void,
) => void;

/** Command port for querying the server's legal targets for a spell on the stack or in hand. */
export function useValidTargetsCommands(): QueryValidTargetsFn {
  const webClient = useWebClient();
  return useCallback<QueryValidTargetsFn>(
    (gameId, params, onResponse, onError) => {
      webClient.request.game.queryValidTargets(gameId, params, onResponse, onError);
    },
    [webClient],
  );
}
