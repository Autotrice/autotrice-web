import { useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore } from 'react';

import { server } from '@cockatrice/datatrice';
import { WebClientContext } from '@cockatrice/datatrice/react';
import type { PlaymatArtItem, UploadPlaymatArtResult } from '@cockatrice/sockatrice';
import {
  playmatArtSnapshot,
  putPlaymatArt,
  setPlaymatArtFetcher,
  subscribePlaymatArt,
} from '@app/services';
import { useAppSelector } from '@app/store';

export type PlaymatArtListState = 'idle' | 'loading' | 'ready' | 'failed';

/** Wires the playmat art fetcher when signed in to a server that supports uploaded playmats. */
export function usePlaymatArtFetcherSync(): void {
  const client = useContext(WebClientContext);
  const isConnected = useAppSelector(server.Selectors.getIsConnected);
  const supportsPlaymatArt = useAppSelector(server.Selectors.getSupportsPlaymatArt);

  useEffect(() => {
    if (client && isConnected && supportsPlaymatArt) {
      setPlaymatArtFetcher((id) => client.request.session.getPlaymatArt(id));
    } else {
      setPlaymatArtFetcher(null);
    }
  }, [client, isConnected, supportsPlaymatArt]);
}

/** Manages the caller's uploaded playmat art: list, cached preview URLs, upload, and delete. */
export function useMyPlaymatArt(enabled: boolean) {
  const client = useContext(WebClientContext);
  const [items, setItems] = useState<PlaymatArtItem[]>([]);
  const [limit, setLimit] = useState(0);
  const [listState, setListState] = useState<PlaymatArtListState>('idle');
  const thumbnails = useSyncExternalStore(subscribePlaymatArt, playmatArtSnapshot, playmatArtSnapshot);
  const requested = useRef(new Set<string>());

  const refresh = useCallback(async () => {
    if (!enabled || !client) {
      return;
    }
    setListState('loading');
    const result = await client.request.session.listMyPlaymatArt();
    if (result.kind === 'ok') {
      setItems(result.items);
      setLimit(result.limit);
      setListState('ready');
    } else {
      setListState('failed');
    }
  }, [client, enabled]);

  useEffect(() => {
    if (!enabled) {
      setItems([]);
      setLimit(0);
      setListState('idle');
      return;
    }
    void refresh();
  }, [enabled, refresh]);

  useEffect(() => {
    if (!enabled || !client) {
      return;
    }
    for (const { id } of items) {
      if (thumbnails.has(id) || requested.current.has(id)) {
        continue;
      }
      requested.current.add(id);
      void client.request.session.getPlaymatArt(id).then((result) => {
        if (result.kind === 'ok' && result.jpeg.length > 0) {
          putPlaymatArt(id, URL.createObjectURL(new Blob([result.jpeg as BlobPart], { type: 'image/jpeg' })));
        }
      });
    }
  }, [client, enabled, items, thumbnails]);

  const upload = useCallback(
    async (name: string, image: Uint8Array): Promise<UploadPlaymatArtResult> => {
      if (!client) {
        return { kind: 'unavailable' };
      }
      const result = await client.request.session.uploadPlaymatArt(name, image);
      if (result.kind === 'ok') {
        if (result.id && image.length > 0) {
          putPlaymatArt(result.id, URL.createObjectURL(new Blob([image as BlobPart], { type: 'image/jpeg' })));
        }
        await refresh();
      }
      return result;
    },
    [client, refresh],
  );

  const remove = useCallback(
    async (id: string): Promise<boolean> => {
      if (!client) {
        return false;
      }
      const result = await client.request.session.deletePlaymatArt(id);
      if (result.kind === 'unavailable') {
        return false;
      }
      setItems((current) => current.filter((item) => item.id !== id));
      return true;
    },
    [client],
  );

  return { items, limit, listState, thumbnails, refresh, upload, remove };
}
