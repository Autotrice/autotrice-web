import { useCallback, useContext } from 'react';
import { WebClientContext } from '@cockatrice/datatrice/react';
import type { CardSupport, QueryCardSupportArgs } from '@cockatrice/sockatrice';

export type QueryCardSupportFn = (
  gameId: number,
  params: QueryCardSupportArgs,
) => Promise<CardSupport | null>;

/** Optional command port for querying server card-effect automation support. Returns null outside a WebClientProvider. */
export function useCardSupportQuery(): QueryCardSupportFn | null {
  const client = useContext(WebClientContext);
  const query = useCallback<QueryCardSupportFn>(
    (gameId, params) => client!.request.game.queryCardSupport(gameId, params),
    [client],
  );
  return client ? query : null;
}
