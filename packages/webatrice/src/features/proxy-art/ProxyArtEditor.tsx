import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { RotateCw } from 'lucide-react';

import { Button } from '@app/components';
import { DialogShell } from '@app/dialogs';
import type { Size } from '@app/utils';

import {
  cropRect,
  FILL_CROP,
  looksBlurry,
  MAX_ZOOM,
  minZoom,
  moveCrop,
  turnCrop,
  turnedSize,
  wholeCrop,
  zoomCrop,
  type CardCrop,
} from './cardCrop';

const KEY_STEP = 0.01;
const KEY_STEP_LARGE = 0.1;
const KEY_ZOOM = 1.1;
const SLIDER_STEPS = 200;
const WHEEL_ZOOM = 0.0015;
/** A trackpad pinch arrives as small wheel steps with Ctrl. */
const PINCH_WHEEL_ZOOM = 0.01;
const LINE_HEIGHT = 16;

const ARROWS: Partial<Record<string, [number, number]>> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

interface Point {
  x: number;
  y: number;
}

/** The middle of the fingers, and how far apart two of them are. */
function spread(points: Point[]) {
  const [a, b = a] = points;
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, distance: Math.hypot(a.x - b.x, a.y - b.y) };
}

function onCard(element: Element, { x, y }: Point): Point {
  const box = element.getBoundingClientRect();
  return { x: (x - box.left) / (box.width || 1), y: (y - box.top) / (box.height || 1) };
}

interface ProxyArtEditorProps {
  file: File;
  /** The picture's size in pixels. */
  picture: Size;
  initial: CardCrop;
  /** How many other images of this size can take the same crop. */
  sameSize: number;
  onApply: (crop: CardCrop, forSameSize: boolean) => void;
  onClose: () => void;
}

/** A card-shaped frame with the picture behind it, to be moved, zoomed and turned. What the frame shows is uploaded. */
export function ProxyArtEditor({ file, picture, initial, sameSize, onApply, onClose }: ProxyArtEditorProps) {
  const { t } = useTranslation();
  const [crop, setCrop] = useState(initial);
  const [forSameSize, setForSameSize] = useState(false);
  const [url, setUrl] = useState<string>();
  const frameRef = useRef<HTMLDivElement>(null);
  const pointers = useRef(new Map<number, Point>());
  const sliderId = useId();
  const hintId = useId();

  useEffect(() => {
    const made = URL.createObjectURL(file);
    setUrl(made);
    return () => URL.revokeObjectURL(made);
  }, [file]);

  // React's own wheel listener is passive, and the dialog would scroll along.
  useEffect(() => {
    const frame = frameRef.current;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const pixels = event.deltaMode === WheelEvent.DOM_DELTA_PIXEL ? event.deltaY : event.deltaY * LINE_HEIGHT;
      const factor = Math.exp(-pixels * (event.ctrlKey ? PINCH_WHEEL_ZOOM : WHEEL_ZOOM));
      const at = onCard(event.currentTarget as Element, { x: event.clientX, y: event.clientY });
      setCrop((current) => zoomCrop(picture, current, current.zoom * factor, at));
    };
    frame?.addEventListener('wheel', onWheel, { passive: false });
    return () => frame?.removeEventListener('wheel', onWheel);
  }, [picture]);

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || pointers.current.size >= 2) {
      return;
    }
    event.currentTarget.setPointerCapture?.(event.pointerId);
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!pointers.current.has(event.pointerId)) {
      return;
    }
    const before = spread([...pointers.current.values()]);
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const after = spread([...pointers.current.values()]);
    const from = onCard(event.currentTarget, before);
    const to = onCard(event.currentTarget, after);
    const factor = before.distance > 0 ? after.distance / before.distance : 1;
    setCrop((current) => {
      const moved = moveCrop(picture, current, to.x - from.x, to.y - from.y);
      return factor === 1 ? moved : zoomCrop(picture, moved, moved.zoom * factor, to);
    });
  };

  const onPointerEnd = (event: PointerEvent<HTMLDivElement>) => {
    pointers.current.delete(event.pointerId);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.ctrlKey || event.metaKey || event.altKey) {
      return;
    }
    const arrow = ARROWS[event.key];
    if (arrow) {
      const step = event.shiftKey ? KEY_STEP_LARGE : KEY_STEP;
      setCrop((current) => moveCrop(picture, current, arrow[0] * step, arrow[1] * step));
    } else if (event.key === '+' || event.key === '=') {
      setCrop((current) => zoomCrop(picture, current, current.zoom * KEY_ZOOM));
    } else if (event.key === '-' || event.key === '_') {
      setCrop((current) => zoomCrop(picture, current, current.zoom / KEY_ZOOM));
    } else {
      return;
    }
    event.preventDefault();
  };

  // Each step of the slider zooms by the same factor.
  const lowest = minZoom(picture, crop);
  const range = Math.log(MAX_ZOOM / lowest);
  const sliderValue = Math.round((Math.log(crop.zoom / lowest) / range) * SLIDER_STEPS);

  const rect = cropRect(picture, crop);
  const turned = turnedSize(picture, crop.turns);
  const percent = (part: number, whole: number) => `${(part / whole) * 100}%`;

  return (
    <DialogShell
      isOpen
      handleClose={onClose}
      title={t('ProxyArt.editor.title')}
      description={<span className="break-all">{file.name}</span>}
      size="xl"
      returnFocusTo={(opener) => opener.closest('li')}
      footer={(
        <>
          <Button variant="quiet" className="mr-auto" onClick={() => setCrop(FILL_CROP)}>{t('ProxyArt.editor.reset')}</Button>
          <Button onClick={onClose}>{t('ProxyArt.editor.cancel')}</Button>
          <Button variant="primary" onClick={() => onApply(crop, forSameSize && sameSize > 0)}>
            {t('ProxyArt.editor.apply')}
          </Button>
        </>
      )}
    >
      <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-start">
        <div
          ref={frameRef}
          role="application"
          tabIndex={0}
          data-autofocus
          data-testid="proxy-art-frame"
          aria-label={t('ProxyArt.editor.frame')}
          aria-describedby={hintId}
          className={[
            'relative aspect-[745/1040] h-[38vh] shrink-0 cursor-move touch-none select-none overflow-hidden sm:h-[min(50vh,560px)]',
            'rounded-[4.75%/3.4%] bg-black ring-1 ring-border-control',
            'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
          ].join(' ')}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerEnd}
          onPointerCancel={onPointerEnd}
          onLostPointerCapture={onPointerEnd}
          onKeyDown={onKeyDown}
        >
          {url && (
            <img
              src={url}
              alt=""
              draggable={false}
              className="pointer-events-none absolute max-w-none bg-white"
              style={{
                width: percent(picture.width, rect.width),
                height: percent(picture.height, rect.height),
                left: percent(turned.width / 2 - rect.x, rect.width),
                top: percent(turned.height / 2 - rect.y, rect.height),
                transform: `translate(-50%, -50%) rotate(${crop.turns * 90}deg)`,
              }}
            />
          )}
        </div>
        <div className="flex w-full min-w-0 flex-1 flex-col gap-3 text-[13px]">
          <div className="flex items-center gap-3">
            <label htmlFor={sliderId}>{t('ProxyArt.editor.zoom')}</label>
            <input
              id={sliderId}
              type="range"
              min={0}
              max={SLIDER_STEPS}
              step={1}
              value={sliderValue}
              aria-valuetext={`${Math.round(crop.zoom * 100)}%`}
              className={[
                'h-1.5 min-w-0 flex-1 cursor-pointer accent-accent coarse:h-11',
                'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
              ].join(' ')}
              onChange={(event) => {
                const zoom = lowest * Math.exp((Number(event.target.value) / SLIDER_STEPS) * range);
                setCrop((current) => zoomCrop(picture, current, zoom));
              }}
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => setCrop((current) => ({ ...FILL_CROP, turns: current.turns }))}>
              {t('ProxyArt.editor.fill')}
            </Button>
            <Button size="sm" onClick={() => setCrop((current) => wholeCrop(picture, current.turns))}>
              {t('ProxyArt.editor.whole')}
            </Button>
            <Button
              size="sm"
              icon={<RotateCw size={13} aria-hidden />}
              onClick={() => setCrop((current) => turnCrop(picture, current))}
            >
              {t('ProxyArt.editor.turn')}
            </Button>
          </div>
          {sameSize > 0 && (
            <label className="flex items-center gap-2 coarse:min-h-11">
              <input type="checkbox" checked={forSameSize} onChange={(event) => setForSameSize(event.target.checked)} />
              {t('ProxyArt.editor.sameSize', { count: sameSize })}
            </label>
          )}
          <p role="status" className="text-[12px] text-warning">
            {looksBlurry(picture, crop) ? t('ProxyArt.editor.blurry') : ''}
          </p>
          <p id={hintId} className="text-[12px] text-text-muted">{t('ProxyArt.editor.hint')}</p>
        </div>
      </div>
    </DialogShell>
  );
}
