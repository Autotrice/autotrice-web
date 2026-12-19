import { useCallback, useEffect, useMemo, useState } from 'react';
import { server } from '@autotrice/data';
import { useWebClient } from '@autotrice/data/react';
import type { ServerInfo_DeckStorage_Folder } from '@autotrice/sockatrice/generated';
import { useAppSelector } from '@app/store';

import { useReduxEffect } from './useReduxEffect';

export interface BackendDeck { id: number; name: string }

export function flattenBackendDecks(folder: ServerInfo_DeckStorage_Folder | undefined): BackendDeck[] {
  return (folder?.items ?? []).flatMap(item => item.file
    ? [{ id: item.id, name: item.name }]
    : item.folder ? flattenBackendDecks(item.folder) : []);
}

export function useBackendDeckList({ beforeRequest }: { beforeRequest?: () => void } = {}) {
  const client = useWebClient();
  const backendDecks = useAppSelector(server.Selectors.getBackendDecks);
  const isConnected = useAppSelector(server.Selectors.getIsConnected);
  // The server refused the list (a guest has no deck storage, or the database is down): stop showing it as loading.
  const [failed, setFailed] = useState(false);
  useReduxEffect(() => setFailed(true), server.Types.DECK_LIST_FAILED, []);
  const refresh = useCallback(() => {
    if (!isConnected) {
      return;
    }
    setFailed(false);
    beforeRequest?.();
    client.request.session.deckList();
  }, [client, isConnected, beforeRequest]);
  useEffect(() => {
    if (!backendDecks) {
      refresh();
    }
  }, [backendDecks, refresh]);
  const decks = useMemo(() => flattenBackendDecks(backendDecks?.root), [backendDecks]);
  return { backendDecks, isConnected, decks, loading: !backendDecks && !failed, failed: !backendDecks && failed, refresh };
}
