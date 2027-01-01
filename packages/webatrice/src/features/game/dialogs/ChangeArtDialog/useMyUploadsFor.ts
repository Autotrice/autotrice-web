import { useEffect, useState } from 'react';

import { server } from '@autotrice/data';
import { useWebClient } from '@autotrice/data/react';
import type { ProxyArtItem } from '@autotrice/sockatrice';
import { uploadMatchesCard } from '@app/services';
import { useAppSelector } from '@app/store';

/** PROXY-ART: the caller's uploads for one card, for the Change art dialog. Empty when the server has no proxy art. */
export function useMyUploadsFor(cardName: string | undefined): ProxyArtItem[] {
  const supported = useAppSelector(server.Selectors.getSupportsProxyArt);
  const webClient = useWebClient();
  const [uploads, setUploads] = useState<ProxyArtItem[]>([]);

  useEffect(() => {
    setUploads([]);
    if (!supported || !cardName) {
      return;
    }
    let live = true;
    void webClient.request.session.listMyProxyArt().then((result) => {
      if (live && result.kind === 'ok') {
        setUploads(result.items.filter((item) => uploadMatchesCard(item.cardName, cardName)));
      }
    });
    return () => {
      live = false;
    };
  }, [supported, cardName, webClient]);

  return uploads;
}
