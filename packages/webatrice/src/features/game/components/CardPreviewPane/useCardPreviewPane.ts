import { useCallback, useEffect, useState } from 'react';

import { ScryfallImageSize } from '@cockatrice/datatrice';
import {
  detailTargetKey,
  faceImageUrl,
  fetchScryfallDetail,
  artPackUrl,
  cardImageUrlByIdOrExactName,
  isFlippableDetail,
  otherCardFace,
  selectCardFaceForDisplay,
  type ScryfallDetail,
} from '@app/services';
import { useArtPacks } from '@app/hooks';

import { useCardInfoRequest, useCardPreview, type PreviewCard } from '../ui/CardPreviewContext';
import { useCardPreviewPopup } from '../CardPreviewPopup/useCardPreviewPopup';

export type PreviewMode = 'image' | 'text' | 'both';

const CARD_PREVIEW_MODE_STORAGE_KEY = 'webatrice.cardPreviewMode';
const CARD_PREVIEW_HIDDEN_STORAGE_KEY = 'webatrice.cardPreviewHidden';

function readPersistedHidden(): boolean {
  try {
    return window.localStorage.getItem(CARD_PREVIEW_HIDDEN_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function persistHidden(hidden: boolean): void {
  try {
    window.localStorage.setItem(CARD_PREVIEW_HIDDEN_STORAGE_KEY, hidden ? '1' : '0');
  } catch {
    return;
  }
}

function readPersistedPreviewMode(): PreviewMode {
  if (typeof window === 'undefined') {
    return 'image';
  }
  try {
    const raw = window.localStorage.getItem(CARD_PREVIEW_MODE_STORAGE_KEY);
    return raw === 'text' || raw === 'both' ? raw : 'image';
  } catch {
    return 'image';
  }
}

type NamedCard = { name: string; scryfallId?: string; generated?: boolean };
type DetailFetchState = 'idle' | 'loading' | 'loaded' | 'not-found';

export interface PreviewText {
  name: string;
  mana: string;
  type: string;
  oracle: string;
  flavor: string;
  pt: string | undefined;
  loyalty: string | undefined;
}

export function previewTextOf(
  detail: ScryfallDetail | null,
  activeName: string | undefined,
  flipped = false,
): PreviewText {
  const face = selectCardFaceForDisplay(detail, activeName ?? '', flipped);
  const power = face?.power ?? detail?.power;
  const toughness = face?.toughness ?? detail?.toughness;
  return {
    name: face?.name ?? detail?.name ?? activeName ?? '',
    mana: face?.mana_cost ?? detail?.mana_cost ?? '',
    type: face?.type_line ?? detail?.type_line ?? '',
    oracle: face?.oracle_text ?? detail?.oracle_text ?? '',
    flavor: face?.flavor_text ?? detail?.flavor_text ?? '',
    pt: power != null && toughness != null ? `${power}/${toughness}` : undefined,
    loyalty: face?.loyalty ?? detail?.loyalty,
  };
}

export function useCardPreviewPane() {
  const hoveredCard = useCardPreview();
  const artPacks = useArtPacks();
  const [mode, setMode] = useState<PreviewMode>(readPersistedPreviewMode);

  useEffect(() => {
    if (typeof window === 'undefined') {
      return;
    }
    try {
      window.localStorage.setItem(CARD_PREVIEW_MODE_STORAGE_KEY, mode);
    } catch {
      return;
    }
  }, [mode]);

  const [hidden, setHidden] = useState(readPersistedHidden);
  const toggleHidden = useCallback(() => {
    setHidden((was) => {
      persistHidden(!was);
      return !was;
    });
  }, []);

  const [overrideStack, setOverrideStack] = useState<NamedCard[]>([]);
  const override = overrideStack.length > 0 ? overrideStack[overrideStack.length - 1] : null;
  const hoveredKey = hoveredCard ? detailTargetKey(hoveredCard) : null;
  useEffect(() => {
    setOverrideStack([]);
  }, [hoveredKey]);

  const activeCard: NamedCard | null = override ?? (hoveredCard
    ? { name: hoveredCard.name, scryfallId: hoveredCard.scryfallId, generated: hoveredCard.generated }
    : null);
  const previousInStack: NamedCard | null = overrideStack.length > 1
    ? overrideStack[overrideStack.length - 2]
    : overrideStack.length === 1 && hoveredCard
      ? { name: hoveredCard.name, scryfallId: hoveredCard.scryfallId }
      : null;

  const navigate = useCallback((next: NamedCard) => {
    setOverrideStack((stack) => [...stack, next]);
  }, []);
  const back = useCallback(() => {
    setOverrideStack((stack) => stack.slice(0, -1));
  }, []);
  useCardInfoRequest(useCallback(
    (card: PreviewCard) => {
      setHidden((was) => {
        if (was) {
          persistHidden(false);
        }
        return false;
      });
      if (hoveredKey && detailTargetKey(card) === hoveredKey) {
        setOverrideStack([]);
      } else {
        navigate({ name: card.name, scryfallId: card.scryfallId, generated: card.generated });
      }
    },
    [hoveredKey, navigate],
  ));

  const [detail, setDetail] = useState<ScryfallDetail | null>(null);
  const [detailFetchState, setDetailFetchState] = useState<DetailFetchState>('idle');
  const [flipped, setFlipped] = useState(false);
  const activeKey = activeCard ? `${detailTargetKey(activeCard)}${activeCard.generated ? '|generated' : ''}` : null;

  useEffect(() => {
    setFlipped(false);
  }, [activeKey, activeCard?.name]);

  const flip = useCallback(() => {
    setFlipped((was) => !was);
  }, []);

  const canFlip = isFlippableDetail(detail);
  const displayedFace = selectCardFaceForDisplay(detail, activeCard?.name ?? '', flipped);
  const otherFace = canFlip ? otherCardFace(detail, displayedFace) : undefined;

  const navigateOrFlip = useCallback((next: NamedCard & { kind?: string }) => {
    if (next.kind === 'face' && canFlip && detail?.card_faces?.some((f) => f.name?.toLowerCase() === next.name.toLowerCase())) {
      setFlipped((was) => !was);
      return;
    }
    navigate({ name: next.name, scryfallId: next.scryfallId });
  }, [canFlip, detail, navigate]);

  const popupPayload = activeCard
    ? { name: activeCard.name, scryfallId: activeCard.scryfallId, imageUri: !override ? hoveredCard?.imageUri : undefined,
      generated: activeCard.generated,
      pt: !override ? hoveredCard?.pt : undefined,
      annotation: !override ? hoveredCard?.annotation : undefined,
      foil: !override ? hoveredCard?.foil : undefined,
      token: !override ? hoveredCard?.token : undefined }
    : null;
  const { isOpen: isPopupOpen, toggle: togglePopup } = useCardPreviewPopup(
    popupPayload,
    mode,
    detail,
    detailFetchState,
    navigateOrFlip,
    previousInStack?.name,
    back,
    flipped,
    flip,
  );

  useEffect(() => {
    if (hidden || !activeCard) {
      setDetail(null);
      setDetailFetchState('idle');
      return;
    }
    if (activeCard.generated) {
      // A generated token has no printing: a by-name lookup would show another token.
      setDetail(null);
      setDetailFetchState('not-found');
      return;
    }
    setDetail(null);
    setDetailFetchState('loading');
    const controller = new AbortController();
    fetchScryfallDetail(activeCard.scryfallId, activeCard.name, controller.signal)
      .then((d) => {
        setDetail(d);
        setDetailFetchState(d ? 'loaded' : 'not-found');
      })
      .catch((e) => {
        if ((e as { name?: string })?.name === 'AbortError') {
          return;
        }
        setDetailFetchState('not-found');
      });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- refetch only when the card identity (`activeKey`) changes
  }, [activeKey, hidden]);

  const faceArtUrl = faceImageUrl(displayedFace, 'png');
  const imageUrl = activeCard && !activeCard.generated
    ? artPackUrl(activeCard.scryfallId, artPacks)
      ?? faceArtUrl
      ?? ((!override && !flipped && hoveredCard?.imageUri)
        ? hoveredCard.imageUri
        : cardImageUrlByIdOrExactName(activeCard, ScryfallImageSize.Png, artPacks))
    : null;

  return {
    mode,
    setMode,
    hidden,
    toggleHidden,
    activeCard,
    override,
    hoveredCard,
    previousInStack,
    navigate: navigateOrFlip,
    back,
    detail,
    detailFetchState,
    flipped,
    canFlip,
    flip,
    displayedFace,
    otherFace,
    isPopupOpen,
    togglePopup,
    imageUrl,
    /** The hovered card's foil finish; a related card opened from it is not foil. */
    foil: override ? undefined : hoveredCard?.foil,
    text: previewTextOf(detail, activeCard?.name, flipped),
  };
}
