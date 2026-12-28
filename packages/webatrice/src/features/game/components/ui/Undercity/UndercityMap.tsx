import { Fragment, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, MapPin } from 'lucide-react';

import { cx } from '@app/utils';

import {
  UNDERCITY_ROOMS,
  UNDERCITY_ROOM_EFFECT_KEYS,
  UNDERCITY_ROOM_NAME_KEYS,
  getReachableRooms,
  type UndercityRoomId,
} from './undercityData';

export interface UndercityChoiceRoom {
  roomId: UndercityRoomId;
  optionIndex: number;
  selected: boolean;
  description?: string;
}

export interface UndercityMapProps {
  variant: 'mini' | 'full';
  currentRoom: UndercityRoomId | null;
  choices?: readonly UndercityChoiceRoom[];
  hoveredChoiceRoom?: UndercityRoomId | null;
  onSelectChoice?: (optionIndex: number) => void;
  onHoverChoice?: (roomId: UndercityRoomId | null) => void;
}

const MINI_X: Record<0 | 1 | 2, number> = { 0: 14, 1: 30, 2: 46 };
const MINI_Y: Record<0 | 1 | 2 | 3 | 4, number> = { 0: 8, 1: 20, 2: 33, 3: 46, 4: 58 };

const FULL_COL_START: Record<0 | 1 | 2, string> = {
  0: 'col-start-1',
  1: 'col-start-2',
  2: 'col-start-3',
};

const FULL_ROW_START: Record<0 | 1 | 2 | 3 | 4, string> = {
  0: 'row-start-1',
  1: 'row-start-2',
  2: 'row-start-3',
  3: 'row-start-4',
  4: 'row-start-5',
};

function getFullRoomCardClass(
  room: (typeof UNDERCITY_ROOMS)[number],
  choice: UndercityChoiceRoom | undefined,
  isCurrent: boolean,
  isHoveredChoice: boolean,
  onPath: boolean,
): string {
  const toneClass = choice?.selected
    ? 'border-accent bg-accent/20 shadow-sm ring-1 ring-accent'
    : choice
      ? isHoveredChoice
        ? 'border-accent bg-accent/15 cursor-pointer'
        : 'border-accent/70 bg-bg-elevated hover:border-accent hover:bg-accent/15 cursor-pointer'
      : isCurrent
        ? 'border-accent bg-accent/15 ring-1 ring-accent'
        : onPath
          ? 'border-accent/45 bg-bg-surface/95'
          : 'border-border-subtle bg-bg-sunken/85 opacity-75';

  return cx(
    FULL_COL_START[room.col],
    FULL_ROW_START[room.tier],
    'flex flex-col gap-0.5 rounded-ui border px-2 py-1.5 text-left transition-colors board-motion',
    toneClass,
  );
}

export default function UndercityMap({
  variant,
  currentRoom,
  choices = [],
  hoveredChoiceRoom = null,
  onSelectChoice,
  onHoverChoice,
}: UndercityMapProps) {
  const { t } = useTranslation();

  const choiceByRoom = useMemo(
    () => new Map<UndercityRoomId, UndercityChoiceRoom>(choices.map((c) => [c.roomId, c])),
    [choices],
  );

  const selectedChoiceRoom = choices.find((c) => c.selected)?.roomId ?? null;
  const previewOrigin = hoveredChoiceRoom ?? selectedChoiceRoom ?? currentRoom;
  const highlightedPath = useMemo(
    () => (previewOrigin != null ? getReachableRooms(previewOrigin) : new Set<UndercityRoomId>()),
    [previewOrigin],
  );

  if (variant === 'mini') {
    const activeEdges = currentRoom != null ? getReachableRooms(currentRoom) : null;
    return (
      <svg
        viewBox="0 0 60 66"
        className="h-full w-full shrink-0"
        aria-hidden="true"
        data-testid="undercity-mini-map"
      >
        {UNDERCITY_ROOMS.map((room) =>
          room.next.map((targetId) => {
            const target = UNDERCITY_ROOMS.find((r) => r.id === targetId);
            if (!target) {
              return null;
            }
            const reachable = activeEdges != null && activeEdges.has(room.id) && activeEdges.has(target.id);
            return (
              <line
                key={`${room.id}-${target.id}`}
                x1={MINI_X[room.col]}
                y1={MINI_Y[room.tier]}
                x2={MINI_X[target.col]}
                y2={MINI_Y[target.tier]}
                stroke="currentColor"
                strokeWidth={reachable ? 1.6 : 1.1}
                className={reachable ? 'text-accent/70' : 'text-text-muted/35'}
              />
            );
          }),
        )}
        {UNDERCITY_ROOMS.map((room) => {
          const isCurrent = room.id === currentRoom;
          const reachable = activeEdges != null && activeEdges.has(room.id);
          return (
            <Fragment key={room.id}>
              {isCurrent && (
                <circle
                  cx={MINI_X[room.col]}
                  cy={MINI_Y[room.tier]}
                  r={6.2}
                  className="fill-accent/25 stroke-accent"
                  strokeWidth={1.2}
                />
              )}
              <circle
                cx={MINI_X[room.col]}
                cy={MINI_Y[room.tier]}
                r={isCurrent ? 3.8 : 2.9}
                data-room-id={room.id}
                data-active={isCurrent ? 'true' : undefined}
                className={cx(
                  isCurrent
                    ? 'fill-accent'
                    : reachable
                      ? 'fill-bg-elevated stroke-accent/65'
                      : 'fill-bg-base stroke-text-muted/45',
                )}
                strokeWidth={isCurrent ? 0 : 1.2}
              />
            </Fragment>
          );
        })}
      </svg>
    );
  }

  // Percentage coordinates inside the 3-column × 5-row room grid for connector arrows.
  const pctX = (col: 0 | 1 | 2) => col === 0 ? 16.6 : col === 1 ? 50 : 83.4;
  const pctY = (tier: 0 | 1 | 2 | 3 | 4) => 10 + tier * 20;

  return (
    <div className="relative select-none" data-testid="undercity-full-map">
      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        className="pointer-events-none absolute inset-0 h-full w-full"
        aria-hidden="true"
      >
        {UNDERCITY_ROOMS.map((room) =>
          room.next.map((targetId) => {
            const target = UNDERCITY_ROOMS.find((r) => r.id === targetId);
            if (!target) {
              return null;
            }
            const onPath = highlightedPath.has(room.id) && highlightedPath.has(target.id);
            const fromCurrent = currentRoom === room.id && choiceByRoom.has(target.id);
            return (
              <line
                key={`${room.id}-${target.id}`}
                x1={pctX(room.col)}
                y1={pctY(room.tier)}
                x2={pctX(target.col)}
                y2={pctY(target.tier)}
                stroke="currentColor"
                strokeWidth={fromCurrent || onPath ? 1.1 : 0.65}
                vectorEffect="non-scaling-stroke"
                className={cx(
                  fromCurrent
                    ? 'text-accent'
                    : onPath
                      ? 'text-accent/65'
                      : 'text-border-subtle',
                )}
              />
            );
          }),
        )}
      </svg>
      <div className="relative z-10 grid grid-cols-3 grid-rows-5 gap-2">
        {UNDERCITY_ROOMS.map((room) => {
          const isCurrent = currentRoom === room.id;
          const choice = choiceByRoom.get(room.id);
          const isHoveredChoice = hoveredChoiceRoom === room.id;
          const onPath = highlightedPath.has(room.id);
          const roomName = t(UNDERCITY_ROOM_NAME_KEYS[room.id]);
          const effectText = choice?.description || t(UNDERCITY_ROOM_EFFECT_KEYS[room.id]);

          const cardClass = getFullRoomCardClass(room, choice, isCurrent, isHoveredChoice, onPath);

          const body = (
            <>
              <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-1 gap-y-0.5">
                <span className="min-w-0 text-[11.5px] font-semibold text-text-primary leading-tight">
                  {roomName}
                </span>
                {isCurrent && (
                  <span
                    className={cx(
                      'inline-flex shrink-0 items-center gap-0.5 whitespace-nowrap rounded bg-accent px-1 py-0.2',
                      'text-[9.5px] font-bold text-text-on-accent',
                    )}
                    data-testid={`undercity-current-${room.id}`}
                  >
                    <MapPin className="h-2.5 w-2.5" aria-hidden="true" />
                    {t('Undercity.currentRoomTag')}
                  </span>
                )}
                {choice && !isCurrent && (
                  <span
                    className={cx(
                      'inline-flex shrink-0 items-center gap-0.5 rounded px-1 py-0.2 text-[9.5px] font-semibold',
                      choice.selected ? 'bg-accent text-text-on-accent' : 'bg-accent/20 text-accent',
                    )}
                  >
                    {choice.selected && <Check className="h-2.5 w-2.5" aria-hidden="true" />}
                    {t('Undercity.choiceTag')}
                  </span>
                )}
              </div>
              {/* #1166: only the room you are in and the rooms you can pick spell out their effect; the rest show
                  their name (effect on hover), which keeps the equal-height rows short. */}
              {(isCurrent || choice) && (
                <p className="text-[10.5px] leading-snug text-text-secondary">{effectText}</p>
              )}
            </>
          );

          if (choice && onSelectChoice) {
            return (
              <button
                key={room.id}
                type="button"
                data-testid={`undercity-map-choice-${room.id}`}
                aria-pressed={choice.selected}
                onClick={() => onSelectChoice(choice.optionIndex)}
                onMouseEnter={() => onHoverChoice?.(room.id)}
                onMouseLeave={() => onHoverChoice?.(null)}
                onFocus={() => onHoverChoice?.(room.id)}
                onBlur={() => onHoverChoice?.(null)}
                className={cardClass}
              >
                {body}
              </button>
            );
          }

          return (
            <div
              key={room.id}
              data-testid={`undercity-map-room-${room.id}`}
              className={cardClass}
              title={isCurrent ? undefined : effectText}
            >
              {body}
            </div>
          );
        })}
      </div>
    </div>
  );
}
