import { useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';

import { battlefieldSlots } from '../../battlefield/Battlefield/battlefieldSlots';
import { useBoardZoom } from '../BoardZoom/boardZoom';
import { useCardScale } from '../CardScaleContext';
import type { BattlefieldCardViewModel } from '../PlayerBoard/playerBoard.types';
import { fitCardScale } from '../seatFit';
import { seatCardScale } from '../seatScale';

export function useSeatCardScale(
  cellRef: RefObject<HTMLElement | null>,
  cards: readonly BattlefieldCardViewModel[],
  playerId: number,
  verticalHand: boolean,
  hasStackColumn = true,
  inlineHand = false,
): number {
  const { scale: boardHeightScale } = useCardScale();
  // A zoomed board lays its seats out larger by the zoom; the cards fit the seat as if unzoomed, then grow by the
  // zoom, so zooming past the fit clamp still brings cards closer.
  const zoom = useBoardZoom();
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const [size, setSize] = useState<{ width: number; height: number }>({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const el = cellRef.current;
    if (!el) {
      return undefined;
    }
    // Kept unzoomed (the seat's size at 1x, to the half pixel), so a zoom commit lays the seat out at its new scale
    // in that same render, and the resize that follows changes nothing.
    const read = () => {
      const rect = el.getBoundingClientRect();
      const width = Math.round((rect.width / zoomRef.current) * 2) / 2;
      const height = Math.round((rect.height / zoomRef.current) * 2) / 2;
      setSize((prev) => (prev.width === width && prev.height === height ? prev : { width, height }));
    };
    read();
    if (typeof ResizeObserver === 'undefined') {
      return undefined;
    }
    const observer = new ResizeObserver(read);
    observer.observe(el);
    return () => observer.disconnect();
  }, [cellRef]);
  const heightScale = size.height > 0 ? fitCardScale(size.height, { inlineHand }) : boardHeightScale;
  const slots = useMemo(() => battlefieldSlots(cards, playerId, false).slots, [cards, playerId]);
  return useMemo(
    () => seatCardScale({ seatWidth: size.width, heightScale, slots, verticalHand, hasStackColumn }) * zoom,
    [size.width, heightScale, slots, verticalHand, hasStackColumn, zoom],
  );
}
