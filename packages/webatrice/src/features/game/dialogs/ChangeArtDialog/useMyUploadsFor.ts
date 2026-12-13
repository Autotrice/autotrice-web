import { useEffect, useState } from 'react';

import { server } from '@cockatrice/datatrice';
import { useWebClient } from '@cockatrice/datatrice/react';
import type { ProxyArtItem } from '@cockatrice/sockatrice';
import { useAppSelector } from '@app/store';

/** True when an upload's card name is this card (case and spacing aside; a split card matches its full or front name). */
export function uploadMatchesCard(uploadName: string, cardName: string): boolean {
  const norm = (value: string) => value.trim().replace(/\s+/g, ' ').toLowerCase();
  const upload = norm(uploadName);
  const card = norm(cardName);
  return upload === card || card.split(' // ')[0] === upload;
}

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
