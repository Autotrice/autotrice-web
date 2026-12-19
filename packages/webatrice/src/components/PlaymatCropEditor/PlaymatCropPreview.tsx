import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { useTranslation } from 'react-i18next';

import { type games } from '@cockatrice/datatrice';
import { applyCropDrag, cx, type Size } from '@app/utils';

import PlaymatImage from '../PlaymatImage/PlaymatImage';

interface PlaymatCropPreviewProps {
  playmat: games.Playmat;
  params: games.PlaymatParams;
  area: Size;
  onChange: (params: games.PlaymatParams) => void;
  className?: string;
}

const sameParams = (a: games.PlaymatParams, b: games.PlaymatParams) =>
  a.marginPctL === b.marginPctL
  && a.marginPctR === b.marginPctR
  && a.verticalOffset === b.verticalOffset
  && a.zoom === b.zoom;

export default function PlaymatCropPreview({ playmat, params, area, onChange, className }: PlaymatCropPreviewProps) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState<games.PlaymatParams | null>(null);
  const [dragging, setDragging] = useState(false);
  const start = useRef<{ x: number; y: number; params: games.PlaymatParams } | null>(null);

  useEffect(() => {
    if (!dragging) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') {
        return;
      }
      start.current = null;
      setDraft(null);
      setDragging(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [dragging]);

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) {
      return;
    }
    event.preventDefault();
    start.current = { x: event.clientX, y: event.clientY, params };
    setDraft(null);
    setDragging(true);
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const origin = start.current;
    if (!origin) {
      return;
    }
    setDraft(applyCropDrag(origin.params, { dx: event.clientX - origin.x, dy: event.clientY - origin.y }, area));
  };

  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    const origin = start.current;
    start.current = null;
    setDragging(false);
    setDraft(null);
    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    if (draft && origin && !sameParams(draft, origin.params)) {
      onChange(draft);
    }
  };

  const onPointerCancel = () => {
    start.current = null;
    setDraft(null);
    setDragging(false);
  };

  return (
    <div className="flex shrink-0 flex-col gap-1">
      <div
        className={cx('relative touch-none select-none overflow-hidden bg-bg-base', className)}
        style={area}
        role="img"
        aria-label={t('PlaymatSettings.crop.preview')}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
      >
        <PlaymatImage playmat={{ ...playmat, params: draft ?? params }} area={area} />
      </div>
      <p className="text-[12px] text-text-muted">{t('PlaymatSettings.crop.previewHint')}</p>
    </div>
  );
}
