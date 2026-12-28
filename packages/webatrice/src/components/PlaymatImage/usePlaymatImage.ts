import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { ScryfallImageSize, type games } from '@autotrice/data';
import { useCardDataPreferences, useCardImageUrls, useImageCandidates, useNameImages } from '@app/hooks';
import {
  CardDTO,
  isPlaymatArtId,
  playmatArtSnapshot,
  printingsOf,
  requestPlaymatArt,
  sortBySetPreference,
  subscribePlaymatArt,
  type CardImageSubject,
} from '@app/services';

import { playmatArtCropUrls, playmatFullImageUrls, playmatImageSources } from './playmatImageUrls';

const NO_PREFERENCES = new Map();
const NOOP = () => {};

export interface PlaymatImageState {
  src: string | null;
  onError: () => void;
  isArtCrop: boolean;
  landscapeCard: boolean;
}

export function usePlaymatImage({ cardName, cardProviderId }: games.Playmat): PlaymatImageState {
  const customArt = isPlaymatArtId(cardProviderId);
  const customUrls = useSyncExternalStore(subscribePlaymatArt, playmatArtSnapshot, playmatArtSnapshot);
  const [lookup, setLookup] = useState<{ name: string; card: CardDTO | undefined }>();
  useEffect(() => {
    if (customArt) {
      requestPlaymatArt(cardProviderId);
      return;
    }
    let active = true;
    void CardDTO.get(cardName).then(
      (card) => {
        if (active) {
          setLookup({ name: cardName, card });
        }
      },
      () => {
        if (active) {
          setLookup({ name: cardName, card: undefined });
        }
      },
    );
    return () => {
      active = false;
    };
  }, [cardName, cardProviderId, customArt]);
  const card = lookup?.name === cardName ? lookup.card : undefined;
  const subject = useMemo<CardImageSubject | undefined>(() => {
    if (customArt || lookup?.name !== cardName) {
      return undefined;
    }
    if (!card) {
      return { name: { value: cardName } };
    }
    const printings = printingsOf(card);
    return { ...card, set: [
      ...printings.filter((printing) => printing.uuid === cardProviderId),
      ...printings.filter((printing) => printing.uuid !== cardProviderId),
    ] };
  }, [customArt, lookup, card, cardName, cardProviderId]);
  const preferred = card && printingsOf(card).find((printing) => printing.uuid === cardProviderId);
  const preferences = useCardDataPreferences();
  const setPreferences = preferences.value?.setPreferences ?? NO_PREFERENCES;
  const candidates = useCardImageUrls(subject, preferred?.value, ScryfallImageSize.Large);
  const nameImages = useNameImages();
  const sources = useMemo(() => {
    const firstPrinting = card && sortBySetPreference(printingsOf(card), (printing) => printing.value, setPreferences)[0];
    return playmatImageSources(
      playmatArtCropUrls(cardName, [cardProviderId, firstPrinting?.uuid]),
      playmatFullImageUrls(candidates, cardName, cardProviderId, !!preferred),
    );
    // nameImages: the by-name art crop joins the list once its name resolves.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [candidates, card, cardName, cardProviderId, preferred, setPreferences, nameImages]);
  const { src, onError } = useImageCandidates(sources.urls);
  if (customArt) {
    return {
      src: customUrls.get(cardProviderId) ?? null,
      onError: NOOP,
      isArtCrop: true,
      landscapeCard: false,
    };
  }
  return {
    src,
    onError,
    isArtCrop: !!src && sources.artCrops.has(src),
    landscapeCard: card?.landscapeOrientation?.value === '1',
  };
}
