import { MapPin } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { cx } from '@app/utils';

import { UNDERCITY_ROOM_NAME_KEYS, type UndercityRoomId } from './undercityData';

/** Room rectangles measured from the 672x936 Scryfall Undercity image, as [left, top, right, bottom] in px. */
const IMG_W = 672;
const IMG_H = 936;
const ROOM_RECTS: Record<UndercityRoomId, readonly [number, number, number, number]> = {
  1: [55, 185, 620, 283],
  2: [55, 295, 335, 390],
  3: [345, 295, 620, 390],
  4: [55, 400, 268, 540],
  5: [275, 395, 405, 540],
  6: [410, 400, 620, 540],
  7: [55, 545, 335, 678],
  8: [340, 545, 620, 678],
  9: [55, 690, 620, 855],
};

const BUTTON_TAG = 'button';
const DIV_TAG = 'div';

const ROOM_IDS = Object.keys(ROOM_RECTS).map(Number) as UndercityRoomId[];

/** The real Undercity card with transparent per-room hotspots; the current room is ringed and the rest dimmed. */
export default function UndercityCardMap({
  src,
  currentRoom,
  onError,
  choosable,
  selectedRooms,
  onChoose,
  onHoverRoom,
}: {
  src: string;
  currentRoom: UndercityRoomId | null;
  onError: () => void;
  /** Rooms the player may legally move to, as supplied by the server prompt; enables choose mode. */
  choosable?: readonly UndercityRoomId[];
  selectedRooms?: readonly UndercityRoomId[];
  onChoose?: (roomId: UndercityRoomId) => void;
  onHoverRoom?: (roomId: UndercityRoomId | null) => void;
}) {
  const { t } = useTranslation();
  const choosing = choosable != null && onChoose != null;
  return (
    <div
      className="relative mx-auto w-full select-none"
      style={{ aspectRatio: `${IMG_W} / ${IMG_H}`, maxWidth: 340 }}
      data-testid="undercity-card-map"
    >
      <img
        src={src}
        alt={t('Undercity.title')}
        draggable={false}
        data-testid="undercity-panel-art"
        className="absolute inset-0 h-full w-full rounded-[4%/2.9%]"
        onError={onError}
      />
      {ROOM_IDS.map((id) => {
        const [l, tp, r, b] = ROOM_RECTS[id];
        const isCurrent = id === currentRoom;
        const name = t(UNDERCITY_ROOM_NAME_KEYS[id]);
        const canChoose = choosing && choosable.includes(id);
        const isSelected = canChoose && (selectedRooms?.includes(id) ?? false);
        const dim = choosing ? !canChoose && !isCurrent : currentRoom != null && !isCurrent;
        const Tag = canChoose ? BUTTON_TAG : DIV_TAG;
        return (
          <Tag
            key={id}
            {...(canChoose
              ? {
                type: 'button' as const,
                'aria-pressed': isSelected,
                onClick: () => onChoose(id),
                onMouseEnter: () => onHoverRoom?.(id),
                onMouseLeave: () => onHoverRoom?.(null),
                onFocus: () => onHoverRoom?.(id),
                onBlur: () => onHoverRoom?.(null),
              }
              : {})}
            title={name}
            aria-label={name}
            data-testid={`undercity-hotspot-${id}`}
            data-active={isCurrent ? 'true' : undefined}
            data-choosable={canChoose ? 'true' : undefined}
            className={canChoose
              ? cx(
                'board-motion absolute cursor-pointer rounded-[3px] bg-transparent p-0 transition-colors',
                'hover:bg-teal-300/25 focus-visible:bg-teal-300/25 focus-visible:outline-teal-200',
              )
              : 'absolute rounded-[3px]'}
            style={{
              left: `${(l / IMG_W) * 100}%`,
              top: `${(tp / IMG_H) * 100}%`,
              width: `${((r - l) / IMG_W) * 100}%`,
              height: `${((b - tp) / IMG_H) * 100}%`,
              ...(dim ? { background: 'rgba(0,0,0,0.45)' } : null),
              ...(canChoose
                ? {
                  outline: '2px dashed rgb(45 212 191)',
                  outlineOffset: -2,
                  zIndex: 2,
                  ...(isSelected ? { background: 'rgba(45,212,191,0.32)', boxShadow: '0 0 10px 2px rgba(45,212,191,0.55)' } : null),
                }
                : null),
              ...(isCurrent && !canChoose
                ? { outline: '2px solid rgb(45 212 191)', boxShadow: '0 0 10px 2px rgba(45,212,191,0.55)', zIndex: 1 }
                : null),
            }}
          >
            {isCurrent && (
              <span
                data-testid={`undercity-current-${id}`}
                className={cx(
                  'pointer-events-none absolute bottom-0 left-1/2 inline-flex -translate-x-1/2 translate-y-1/2 items-center gap-0.5',
                  'whitespace-nowrap rounded bg-teal-400 px-1 text-[9.5px] font-bold leading-4 text-black shadow',
                )}
              >
                <MapPin className="h-2.5 w-2.5" aria-hidden="true" />
                {t('Undercity.currentRoomTag')}
              </span>
            )}
          </Tag>
        );
      })}
    </div>
  );
}
