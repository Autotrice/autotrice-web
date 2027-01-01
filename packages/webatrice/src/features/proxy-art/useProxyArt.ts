import { useCallback, useContext, useEffect, useRef, useState } from 'react';

import type { ProxyArtItem, UploadProxyArtResult } from '@autotrice/sockatrice';
import { WebClientContext } from '@autotrice/data/react';
import { useMountedRef } from '@app/hooks';

import { createLimiter } from './createLimiter';

export type ListState = 'loading' | 'ready' | 'failed';

const THUMBNAILS_AT_ONCE = 4;

/** The caller's proxy art: the list, a thumbnail URL per id, upload and delete. An upload doesn't refresh the list. */
export function useProxyArt() {
  const client = useContext(WebClientContext);
  const [items, setItems] = useState<ProxyArtItem[]>([]);
  const [limit, setLimit] = useState(0);
  const [listState, setListState] = useState<ListState>('loading');
  const [thumbnails, setThumbnails] = useState<Record<string, string>>({});
  const requested = useRef(new Set<string>());
  const urls = useRef<string[]>([]);

  const limitThumbnails = useRef(createLimiter(THUMBNAILS_AT_ONCE));
  const mounted = useMountedRef();

  /** Reloads the list; resolves to it, or to null when it couldn't be loaded. */
  const refresh = useCallback(async (): Promise<ProxyArtItem[] | null> => {
    if (!client) {
      return null;
    }
    setListState('loading');
    const result = await client.request.session.listMyProxyArt();
    if (result.kind === 'ok') {
      setItems(result.items);
      setLimit(result.limit);
      setListState('ready');
      return result.items;
    }
    setListState('failed');
    return null;
  }, [client]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (!client) {
      return;
    }
    for (const { id } of items) {
      if (requested.current.has(id)) {
        continue;
      }
      requested.current.add(id);
      void limitThumbnails.current(async () => {
        if (!mounted.current) {
          return;
        }
        const result = await client.request.session.getProxyArt(id);
        if (result.kind !== 'ok' || !mounted.current) {
          return;
        }
        const url = URL.createObjectURL(new Blob([result.jpeg as BlobPart], { type: 'image/jpeg' }));
        urls.current.push(url);
        setThumbnails((current) => ({ ...current, [id]: url }));
      });
    }
  }, [client, items, mounted]);

  useEffect(() => () => urls.current.forEach((url) => URL.revokeObjectURL(url)), []);

  const upload = useCallback(
    async (cardName: string, image: Uint8Array): Promise<UploadProxyArtResult> =>
      (client ? client.request.session.uploadProxyArt(cardName, image) : { kind: 'unavailable' }),
    [client],
  );

  const remove = useCallback(
    async (id: string): Promise<boolean> => {
      if (!client) {
        return false;
      }
      const result = await client.request.session.deleteProxyArt(id);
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
