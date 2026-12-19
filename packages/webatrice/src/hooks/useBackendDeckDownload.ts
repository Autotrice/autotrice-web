import { useCallback } from 'react';
import { useWebClient } from '@autotrice/data/react';
import type { RequestId } from '@autotrice/sockatrice/types';

export function useBackendDeckDownload() {
  const client = useWebClient();
  return useCallback(
    (deckId: number, ...correlation: [requestId?: RequestId]) => client.request.session.deckDownload(deckId, ...correlation),
    [client],
  );
}
