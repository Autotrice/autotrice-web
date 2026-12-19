import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';

import { ScryfallImageSize } from '@cockatrice/datatrice';

import { CardRelatedLinks, ManaSymbols, SymbolText } from '@app/components';
import {
  detailTargetKey,
  faceImageUrl,
  fetchScryfallDetail,
  artPackUrl,
  cardImageUrlById,
  getScryfallUrlByName,
  type ScryfallDetail,
} from '@app/services';
import { useArtPacks } from '@app/hooks';

import { useBigPreviewAnchor, useBigPreviewCard, useCardPreviewActions } from '../CardPreviewContext';

import { CARD_CORNER_RADIUS } from '../SeatCard/cardSize';
import PreviewCardImage from '../PreviewCardImage/PreviewCardImage';
import { HoverCardZoom } from './HoverCardZoom';
import { useFloatingPreviewLayout } from './useFloatingPreview';
import { CardStateLists, CardStateOverlay } from './CardStatePanel';

export const ZOOM_CHROME = { x: 24, y: 24, textWidth: 292 } as const;

export function BigCardPreview() {
  const { t } = useTranslation();
  const artPacks = useArtPacks();
  const card = useBigPreviewCard();
  const anchor = useBigPreviewAnchor();
  const layout = useFloatingPreviewLayout(anchor, ZOOM_CHROME);
  const { openBigPreview, closeBigPreview } = useCardPreviewActions();
  const [detail, setDetail] = useState<ScryfallDetail | null>(null);

  // A preview opened by a tap (Inspect) has no release to close it: the next press anywhere does. Hold-style
  // openers (middle-click, Z) close it on release first; this listener only arms after the opening press.
  useEffect(() => {
    if (!card) {
      return undefined;
    }
    window.addEventListener('pointerdown', closeBigPreview, true);
    return () => window.removeEventListener('pointerdown', closeBigPreview, true);
  }, [card, closeBigPreview]);

  const hoverKey = card ? `${detailTargetKey(card)}${card.generated ? '|generated' : ''}` : null;

  useEffect(() => {
    if (!card || card.generated) {
      setDetail(null);
      return;
    }
    setDetail(null);
    const controller = new AbortController();
    fetchScryfallDetail(card.scryfallId, card.name, controller.signal)
      .then((d) => setDetail(d))
      .catch((e) => {
        if ((e as { name?: string })?.name === 'AbortError') {
          return;
        }
      });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- refetch only when the card identity (`hoverKey`) changes
  }, [hoverKey]);

  // Pick the face matching the hovered name — same logic as
  // CardPreviewPane. Falls back to face-0 for classic single-face
  // records. Face-level fields win over top-level so a transformed
  // card shows its back-face oracle/PT instead of the front's.
  const face =
    detail?.card_faces?.find(
      (f) => f.name?.toLowerCase() === card?.name.toLowerCase(),
    ) ?? detail?.card_faces?.[0];

  // `card.imageUri` wins when set — mirrors PreviewCard.imageUri so
  // DFC back-face art shows correctly in the zoom modal. Falls back
  // to the matched face's Scryfall image_uris when available.
  const imageUrl = card && !card.generated
    ? card.imageUri
      ? card.imageUri
      : artPackUrl(card.scryfallId, artPacks)
        ?? faceImageUrl(face, 'large')
        ?? (card.scryfallId
          ? cardImageUrlById(card.scryfallId, ScryfallImageSize.Large, card.name, artPacks)
          : getScryfallUrlByName(card.name, ScryfallImageSize.Large))
    : null;
  const displayName = face?.name ?? detail?.name ?? card?.name ?? '';
  const displayMana = face?.mana_cost ?? detail?.mana_cost ?? '';
  const displayType = face?.type_line ?? detail?.type_line ?? '';
  const displayOracle = face?.oracle_text ?? detail?.oracle_text ?? '';
  const displayFlavor = face?.flavor_text ?? detail?.flavor_text ?? '';
  const displayPT =
    (face?.power ?? detail?.power) != null &&
    (face?.toughness ?? detail?.toughness) != null
      ? `${face?.power ?? detail?.power}/${face?.toughness ?? detail?.toughness}`
      : undefined;
  const displayLoyalty = face?.loyalty ?? detail?.loyalty;
  // Live P/T from the store wins over the printing's: counters and pumps
  // after combat started must show here too.
  const shownPT = card?.pt || displayPT;

  if (!card) {
    return <HoverCardZoom />;
  }

  return createPortal(
    <div
      data-testid="big-card-preview"
      className="pointer-events-none fixed z-[1400] flex rounded-lg border border-border-subtle bg-bg-surface p-3 shadow-2xl"
      style={{ left: layout.left, top: layout.top }}
    >
      {imageUrl && (
        <div className="relative shrink-0">
          <PreviewCardImage
            src={imageUrl}
            name={displayName}
            foil={card?.foil}
            orientation="portrait"
            className="block shrink-0 shadow-lg"
            style={{
              width: layout.imageWidth,
              borderRadius: CARD_CORNER_RADIUS,
              imageRendering: '-webkit-optimize-contrast',
            }}
          />
          {layout.textWidth === 0 && <CardStateOverlay card={card} />}
        </div>
      )}
      {layout.textWidth > 0 && (
        <div
          className="flex min-h-0 flex-col gap-3 overflow-y-auto pl-3 text-sm text-text-primary"
          style={{ width: layout.textWidth, maxHeight: layout.imageHeight }}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="text-lg font-semibold leading-tight">{displayName}</div>
              {displayType && <div className="mt-1 text-sm italic text-text-secondary">{displayType}</div>}
            </div>
            {displayMana && (
              <div className="shrink-0">
                <ManaSymbols cost={displayMana} size={18} />
              </div>
            )}
          </div>
          <div data-testid="big-card-state" className="flex flex-col gap-1.5 border-t border-border-subtle pt-3 empty:hidden">
            <CardStateLists card={card} />
          </div>
          {displayOracle && (
            <div className="whitespace-pre-line border-t border-border-subtle pt-3 leading-relaxed">
              <SymbolText text={displayOracle} size={14} />
            </div>
          )}
          {displayFlavor && (
            <div className="whitespace-pre-line border-t border-border-subtle pt-3 italic leading-snug text-text-muted">
              {displayFlavor}
            </div>
          )}
          {(shownPT || displayLoyalty) && (
            <div className="mt-auto border-t border-border-subtle pt-3 text-right text-base font-semibold tabular-nums">
              {shownPT ?? displayLoyalty}
            </div>
          )}
          {!detail && <div className="italic text-text-muted">{t('CardPreviewPane.loading')}</div>}
          {detail && (
            <CardRelatedLinks
              faces={detail.card_faces}
              allParts={detail.all_parts}
              parentName={detail.name}
              parentTypeLine={displayType || detail.type_line}
              currentFaceName={displayName}
              onNavigate={openBigPreview}
            />
          )}
        </div>
      )}
    </div>,
    document.body,
  );
}
