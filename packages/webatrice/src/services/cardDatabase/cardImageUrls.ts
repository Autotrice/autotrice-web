import { ScryfallImageSize } from '@autotrice/data';

import { getScryfallUrlById, isScryfallId, peekNameImageId, requestNameImage } from '../scryfall';
import type { CardInSet, CardProperties, XmlNode } from '../dexie/types';
import { expandPictureUrlTemplate } from './pictureUrlTemplates';
import { sortBySetPreference, type SetPreferenceMap } from './setPriority';

export interface CardImageSubject {
  name?: XmlNode<string>;
  prop?: CardProperties;
  set?: CardInSet | CardInSet[];
}

export interface CardImageOptions {
  templates: readonly string[];
  setPreferences: SetPreferenceMap;
  setLongNames?: ReadonlyMap<string, string>;
  preferredSet?: string;
  pinnedPrintingId?: string;
  lang?: string;
  fallbackSize?: ScryfallImageSize;
}

export function printingsOf(card: CardImageSubject): CardInSet[] {
  if (!card.set) {
    return [];
  }
  return Array.isArray(card.set) ? card.set : [card.set];
}

export function printingProperties(printing: CardInSet): Record<string, string> {
  const props: Record<string, string> = {};
  for (const [key, value] of Object.entries(printing)) {
    if (key !== 'value' && typeof value === 'string') {
      props[key === 'picURL' ? 'picurl' : key] = value;
    }
  }
  return props;
}

export function cardProperties(card: CardImageSubject): Record<string, string> {
  const props: Record<string, string> = {};
  for (const [key, node] of Object.entries(card.prop?.value ?? {})) {
    if (typeof node?.value === 'string') {
      props[key] = node.value;
    }
  }
  return props;
}

const SCRYFALL_API_ORIGIN = 'https://api.scryfall.com/';
const API_CARD_IMAGE = /^https:\/\/api\.scryfall\.com\/cards\/([^/?#]+)\?(.*)$/i;

/**
 * A Scryfall API image URL for a card id (an unscheduled API hit from an `<img>`) as the same picture on the image
 * CDN, which is not rate limited. Any other URL is returned as it is.
 */
export function cdnPictureUrl(url: string): string {
  const match = API_CARD_IMAGE.exec(url);
  if (!match || !isScryfallId(match[1])) {
    return url;
  }
  const params = new URLSearchParams(match[2]);
  if (params.get('format') !== 'image') {
    return url;
  }
  return getScryfallUrlById(match[1], ScryfallImageSize.Large, params.get('face') === 'back' ? 'back' : 'front');
}

export function resolvePrintingImageUrls(
  card: CardImageSubject,
  printing: CardInSet | undefined,
  options: Pick<CardImageOptions, 'templates' | 'setLongNames' | 'lang'>,
): string[] {
  const name = card.name?.value ?? '';
  const urls: string[] = [];
  const printingProps = printing ? printingProperties(printing) : {};

  if (printingProps.picurl) {
    urls.push(printingProps.picurl);
  }

  const props = cardProperties(card);
  const set = printing?.value
    ? { code: printing.value, longName: options.setLongNames?.get(printing.value), printing: printingProps }
    : undefined;

  for (const template of options.templates) {
    const url = expandPictureUrlTemplate(template, { name, props, set, lang: options.lang ?? 'en' });
    // An API picture that has no CDN form (by multiverse id) is left out: an <img> may not ask api.scryfall.com.
    const picture = url && cdnPictureUrl(url);
    if (picture && !picture.startsWith(SCRYFALL_API_ORIGIN)) {
      urls.push(picture);
    }
  }
  return urls;
}

export function resolveCardImageUrls(card: CardImageSubject, options: CardImageOptions): string[] {
  const sorted = options.pinnedPrintingId && !options.preferredSet
    ? printingsOf(card).filter((printing) => printing.uuid === options.pinnedPrintingId)
    : sortBySetPreference(printingsOf(card), (p) => p.value, options.setPreferences);
  if (options.preferredSet) {
    const index = sorted.findIndex((p) => p.value === options.preferredSet);
    if (index > 0) {
      sorted.unshift(...sorted.splice(index, 1));
    }
  }

  const urls = sorted.length
    ? sorted.flatMap((printing) => resolvePrintingImageUrls(card, printing, options))
    : resolvePrintingImageUrls(card, undefined, options);

  const name = card.name?.value;
  if (name) {
    // Only once the name has an id (a CDN URL): the by-name picture is not asked of Scryfall's API.
    const id = peekNameImageId(name);
    if (id) {
      urls.push(getScryfallUrlById(id, options.fallbackSize ?? ScryfallImageSize.Normal));
    } else {
      requestNameImage(name);
    }
  }
  return [...new Set(urls)];
}
