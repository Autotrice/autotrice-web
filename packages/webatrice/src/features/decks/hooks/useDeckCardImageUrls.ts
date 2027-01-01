import { ScryfallImageSize } from '@autotrice/data';

import { useProxyArtUrl } from '@app/hooks';
import { getScryfallUrlByExactName, imageCandidatesOf, isProxyArtId, PENDING_CARD_IMAGE_URL } from '@app/services';

import type { DeckCard } from '../types';

/**
 * The pictures to try for a deck card, best first. PROXY-ART: a card set to an upload draws the upload once it has
 * been fetched, and its ordinary picture until then or when the upload is gone. The upload's blob URL is only ever
 * resolved here, while drawing: it dies with the page, so the deck keeps the id alone.
 */
export function useDeckCardImageUrls(card: DeckCard): string[] {
  const upload = useProxyArtUrl(card.scryfallId);
  const urls = imageCandidatesOf(card);
  if (!isProxyArtId(card.scryfallId)) {
    return urls;
  }
  const byName = getScryfallUrlByExactName(card.name, ScryfallImageSize.Normal);
  return [...(upload ? [upload] : []), ...urls, ...(byName === PENDING_CARD_IMAGE_URL ? [] : [byName])];
}
