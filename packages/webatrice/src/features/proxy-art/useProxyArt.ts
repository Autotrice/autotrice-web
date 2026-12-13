import { useCallback, useContext, useEffect, useRef, useState } from 'react';

import type { ProxyArtItem, UploadProxyArtResult } from '@cockatrice/sockatrice';
import { WebClientContext } from '@cockatrice/datatrice/react';

export type ListState = 'loading' | 'ready' | 'failed';

/** The caller's proxy art: the list, a thumbnail URL per id, upload and delete. */
export function useProxyArt() {
  const client = useContext(WebClientContext);
  const [items, setItems] = useState<ProxyArtItem[]>([]);
  const [limit, setLimit] = useState(0);
  const [listState, setListState] = useState<ListState>('loading');
  const [thumbnails, setThumbnails] = useState<Record<string, string>>({});
  const requested = useRef(new Set<string>());
  const urls = useRef<string[]>([]);

  const refresh = useCallback(async () => {
    if (!client) {
      return;
    }
    setListState('loading');
    const result = await client.request.session.listMyProxyArt();
    if (result.kind === 'ok') {
      setItems(result.items);
      setLimit(result.limit);
      setListState('ready');
    } else {
      setListState('failed');
    }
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
      void client.request.session.getProxyArt(id).then((result) => {
        if (result.kind !== 'ok') {
          return;
        }
        const url = URL.createObjectURL(new Blob([result.jpeg as BlobPart], { type: 'image/jpeg' }));
        urls.current.push(url);
        setThumbnails((current) => ({ ...current, [id]: url }));
      });
    }
  }, [client, items]);

  useEffect(() => () => urls.current.forEach((url) => URL.revokeObjectURL(url)), []);

  const upload = useCallback(
    async (cardName: string, image: Uint8Array): Promise<UploadProxyArtResult> => {
      if (!client) {
        return { kind: 'unavailable' };
      }
      const result = await client.request.session.uploadProxyArt(cardName, image);
      if (result.kind === 'ok') {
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
