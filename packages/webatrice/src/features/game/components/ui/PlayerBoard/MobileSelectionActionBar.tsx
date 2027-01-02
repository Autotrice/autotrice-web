import { useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { Eye, EyeOff, MoreHorizontal, Play, RotateCw, X } from 'lucide-react';
import { cx } from '@app/utils';

import { boardCardKey, isOwnBoardCard } from '../../../utils/boardCardKey';
import { useCardPreviewActions } from '../CardPreviewContext';
import { ZOOM_CHROME } from '../BigCardPreview/BigCardPreview';
import {
  BOTTOM_OVERLAY_GAP_PX,
  floatingPreviewLayout,
  SELECTION_BAR_CLEARANCE_PX,
} from '../BigCardPreview/previewLayout';
import { useGameViewportContext } from '../GameViewportContext';
import { GAME_FOCUS_RING } from '../focusRing';
import {
  useSeatCommandsContext,
  useSeatInteractionContext,
  useSeatZonesContext,
} from './PlayerSeatContext';
import { tokenArtProps } from './useSeatCardMetadata';

/**
 * Touch-friendly action bar shown on mobile/tablet or coarse-pointer devices whenever
 * a card is selected, giving 1-tap access to Play, Tap/Untap, Inspect, and the full
 * card context menu without relying on right-click.
 */
export default function MobileSelectionActionBar() {
  const { t } = useTranslation();
  const { isCompact, isCoarsePointer, setDockDrawerOpen, openDock, dockInsetPx } = useGameViewportContext();
  const { setHoveredCard, showCardInfo, openBigPreview, setBottomOverlayInset } = useCardPreviewActions();
  const {
    battlefieldDisplayList,
    cardMetaByName,
    handDisplayList,
    isSelf,
    menuOwnerId,
    stackDisplayList,
    tokenArtFor,
  } = useSeatZonesContext();
  const { openSeatCardMenu } = useSeatCommandsContext();
  const {
    cardOps,
    handOps,
    selection,
    setSelection,
  } = useSeatInteractionContext();
  const barRef = useRef<HTMLDivElement>(null);

  const eligible = (isCompact || isCoarsePointer) && !!selection && selection.ids.size > 0;
  const zoneCards = !eligible || !selection
    ? []
    : selection.zone === 'hand'
      ? handDisplayList
      : selection.zone === 'battlefield'
        ? battlefieldDisplayList
        : stackDisplayList;
  const selectedCards = zoneCards.filter((c) => selection?.ids.has(boardCardKey(c, menuOwnerId)));
  const visible = eligible && selectedCards.length > 0;

  // Floating card pop-outs stay above the selected card's action bar (#3097): publish the space the bar takes at
  // the bottom of the viewport while it is on screen, whether it holds Play for a hand card or permanent actions.
  useLayoutEffect(() => {
    if (!visible) {
      return undefined;
    }
    const update = () => {
      const rect = barRef.current?.getBoundingClientRect();
      setBottomOverlayInset(
        rect && rect.height > 0
          ? Math.ceil(window.innerHeight - rect.top + BOTTOM_OVERLAY_GAP_PX)
          : SELECTION_BAR_CLEARANCE_PX,
      );
    };
    update();
    window.addEventListener('resize', update);
    return () => {
      window.removeEventListener('resize', update);
      setBottomOverlayInset(0);
    };
  }, [visible, setBottomOverlayInset]);

  if (!visible) {
    return null;
  }

  const primary = selectedCards[0];
  const primaryKey = boardCardKey(primary, menuOwnerId);
  const primaryBf = selection.zone === 'battlefield'
    ? battlefieldDisplayList.find((c) => boardCardKey(c, menuOwnerId) === primaryKey)
    : undefined;
  // Tapping acts on the player's own cards only, so another player's attached card alone offers no Tap button.
  const tapCard = selection.zone === 'battlefield'
    ? battlefieldDisplayList.find((c) => selection.ids.has(c.id) && isOwnBoardCard(c, menuOwnerId))
    : undefined;
  const title = selectedCards.length === 1
    ? primary.name
    : t('MobileSelectionActionBar.selectedCount', { count: selectedCards.length });

  const openMoreMenu = (e: React.MouseEvent<HTMLButtonElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    openSeatCardMenu({
      kind: selection.zone,
      playerId: menuOwnerId,
      cardId: primaryKey,
      x: Math.max(8, rect.left),
      y: Math.max(8, rect.top - 8),
    });
  };

  const inspectCard = () => {
    const tokenArt = primaryBf && tokenArtFor(primaryBf);
    const preview = {
      name: primary.name,
      ...(tokenArt
        ? tokenArtProps(tokenArt)
        : { scryfallId: primary.scryfallId || cardMetaByName.get(primary.name)?.scryfallId }),
      ...(primaryBf?.pt ? { pt: primaryBf.pt } : {}),
      ...(primary.annotation ? { annotation: primary.annotation } : {}),
      ...(primary.counters ? { counters: primary.counters } : {}),
      ...(primary.foil ? { foil: primary.foil } : {}),
    };
    setHoveredCard(preview);
    showCardInfo(preview);
    // Where the card and its rules text fit side by side, float them over the board instead of opening the panel;
    // the next touch closes them. Narrow phones keep the panel, which has room for the text.
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    if (floatingPreviewLayout(null, viewport, ZOOM_CHROME, SELECTION_BAR_CLEARANCE_PX).textWidth > 0) {
      openBigPreview(preview);
    } else if (openDock) {
      openDock();
    } else if (isCompact) {
      setDockDrawerOpen(true);
    }
  };

  const buttonClass = cx(
    'inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-md border border-border-subtle',
    'bg-bg-elevated px-2.5 py-1 text-xs font-medium text-text-primary hover:border-accent/60',
    'board-motion touch-manipulation transition-colors',
    GAME_FOCUS_RING,
  );
  const primaryBtnClass = cx(
    'inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-md border border-accent/60',
    'bg-accent/20 px-2.5 py-1 text-xs font-semibold text-accent-bright hover:bg-accent/30',
    'board-motion touch-manipulation transition-colors',
    GAME_FOCUS_RING,
  );

  return createPortal(
    <div
      ref={barRef}
      role="toolbar"
      aria-label={t('MobileSelectionActionBar.label')}
      data-testid="mobile-selection-bar"
      onPointerDown={(e) => e.stopPropagation()}
      // On docked layouts keep the bar inside the board column so it never covers the dock's Leave button (#732).
      style={dockInsetPx && dockInsetPx > 0 ? { right: `${dockInsetPx + 8}px` } : undefined}
      className={cx(
        'fixed inset-x-2 bottom-2 z-[310] flex items-center gap-1.5 overflow-x-auto',
        'rounded-xl border border-border-strong bg-bg-surface/95 px-2.5 py-1.5 shadow-glow backdrop-blur-md',
      )}
    >
      <span className="max-w-[140px] shrink truncate text-xs font-semibold text-text-primary">
        {title}
      </span>

      <div className="ml-auto flex shrink-0 items-center gap-1.5">
        {selection.zone === 'hand' && isSelf && (
          <>
            <button
              type="button"
              onClick={() => {
                handOps.forSelection()?.play(false);
                setSelection(null);
              }}
              className={primaryBtnClass}
            >
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t('MobileSelectionActionBar.play')}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                handOps.forSelection()?.play(true);
                setSelection(null);
              }}
              className={buttonClass}
            >
              <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t('MobileSelectionActionBar.playFaceDown')}</span>
            </button>
          </>
        )}

        {tapCard && isSelf && (
          <button
            type="button"
            onClick={() => cardOps.forSelection()?.toggleTapped()}
            className={primaryBtnClass}
          >
            <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>
              {tapCard.tapped
                ? t('MobileSelectionActionBar.untap')
                : t('MobileSelectionActionBar.tap')}
            </span>
          </button>
        )}

        <button type="button" onClick={inspectCard} className={buttonClass}>
          <Eye className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{t('MobileSelectionActionBar.inspect')}</span>
        </button>

        <button type="button" onClick={openMoreMenu} className={buttonClass}>
          <MoreHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{t('MobileSelectionActionBar.more')}</span>
        </button>

        <button
          type="button"
          aria-label={t('MobileSelectionActionBar.clear')}
          onClick={() => setSelection(null)}
          className={cx(
            'inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-text-muted',
            'hover:bg-bg-elevated hover:text-text-primary touch-manipulation',
            GAME_FOCUS_RING,
          )}
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    </div>,
    document.body,
  );
}
