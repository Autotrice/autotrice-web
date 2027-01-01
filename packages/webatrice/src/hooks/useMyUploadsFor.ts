import { useContext, useEffect, useState } from 'react';

import { WebClientContext } from '@autotrice/data/react';
import type { ProxyArtItem } from '@autotrice/sockatrice';
import { uploadMatchesCard } from '@app/services';

import { useProxyArtAvailable } from './useArtPacks';

const NONE: ProxyArtItem[] = [];

/**
 * PROXY-ART: the caller's uploads for one card, asked for again each time the card changes (or a dialog reopens).
 * Empty, without a request, when signed out or when the server has no proxy art.
 */
export function useMyUploadsFor(cardName: string | undefined): ProxyArtItem[] {
  const available = useProxyArtAvailable();
  const client = useContext(WebClientContext);
  const [uploads, setUploads] = useState<ProxyArtItem[]>(NONE);

  useEffect(() => {
    setUploads(NONE);
    if (!available || !client || !cardName) {
      return;
    }
    let live = true;
    void client.request.session.listMyProxyArt().then((result) => {
      if (live && result.kind === 'ok') {
        setUploads(result.items.filter((item) => uploadMatchesCard(item.cardName, cardName)));
      }
    });
    return () => {
      live = false;
    };
  }, [available, cardName, client]);

  return uploads;
}
