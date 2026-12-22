import { ScryfallImageSize } from '@autotrice/data';

import { cleanScryfallName, isScryfallId, scryfallCardUrl } from './client';
import cardBackUrl from './cardback.svg?inline';
import { peekNameImageId, requestNameImage } from './nameImages';

/**
 * Cockatrice's own card back (GPL-2.0), bundled so no third-party artwork or logo is hot-linked.
 * Imported inline (a data URL inside the JS bundle) rather than as a separate hashed asset: the
 * service worker does not precache SVG assets, so an offline player, or a deploy that changed the
 * file, showed a broken hand/library image until the card back was fetched again.
 */
export const CARD_BACK_URL: string = cardBackUrl;

/** A transparent 1x1 gif, drawn while a card's picture is still being looked up by name. */
export const PENDING_CARD_IMAGE_URL = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

export function getScryfallUrlById(
  providerId: string,
  size: ScryfallImageSize = ScryfallImageSize.Small,
  face: 'front' | 'back' = 'front',
): string {
  // The image CDN is not rate limited, unlike api.scryfall.com.
  if (isScryfallId(providerId)) {
    const id = providerId.toLowerCase();
    const ext = size === ScryfallImageSize.Png ? 'png' : 'jpg';
    return `https://cards.scryfall.io/${size}/${face}/${id[0]}/${id[1]}/${id}.${ext}`;
  }
  return `${scryfallCardUrl(providerId)}?format=image&version=${size}`;
}

export function getScryfallUrlByExactName(
  name: string,
  size: ScryfallImageSize = ScryfallImageSize.Small,
): string {
  const trimmed = name.trim();
  if (!trimmed) {
    return PENDING_CARD_IMAGE_URL;
  }
  // Never by name from the browser: api.scryfall.com limits that and locks the address out. See ./nameImages.
  const id = peekNameImageId(trimmed);
  if (id) {
    return getScryfallUrlById(id, size);
  }
  requestNameImage(trimmed);
  return PENDING_CARD_IMAGE_URL;
}

export function getScryfallUrlByName(
  name: string,
  size: ScryfallImageSize = ScryfallImageSize.Small,
): string {
  // See .github/instructions/webatrice.instructions.md#protocol-quirks.
  return getScryfallUrlByExactName(cleanScryfallName(name), size);
}

export function getScryfallUrl(
  card: { providerId?: string; name?: string },
  size: ScryfallImageSize = ScryfallImageSize.Small,
): string | null {
  if (card.providerId) {
    return getScryfallUrlById(card.providerId, size);
  }
  if (card.name) {
    return getScryfallUrlByName(card.name, size);
  }
  return null;
}

export function getScryfallSymbolUrl(symbol: string): string {
  const inner = /^\{[^}]+\}$/.test(symbol) ? symbol.slice(1, -1) : symbol;
  return `https://svgs.scryfall.io/card-symbols/${inner.replace(/\//g, '')}.svg`;
}

export function getScryfallUrlByIdOrExactName(
  card: { scryfallId?: string; name: string },
  size: ScryfallImageSize,
): string {
  return card.scryfallId
    ? getScryfallUrlById(card.scryfallId, size)
    : getScryfallUrlByExactName(card.name, size);
}
