import type { HTMLAttributes, MouseEvent, PointerEvent } from 'react';
import { ZoneName } from '@autotrice/sockatrice';

import { TOUCH_PAN_X } from '../../../hooks/touchGesture';
import { CARD_CORNER_RADIUS } from '../SeatCard/cardSize';
import { HandManaBar } from '../SeatCard/ManaIndicator';
import type { LandManaIndicator, ManaCostPip } from '../SeatCard/manaIndicators';
import Card from '../SeatCard/SeatCard';
import { GAME_FOCUS_RING } from '../focusRing';
import { SELECTED_RING } from '../seatColors/seatColors';
import type { PlayerCardViewModel } from '../PlayerBoard/playerBoard.types';
import type { FanPose } from './handFan';

export interface HandCardTileProps {
  card: PlayerCardViewModel;
  ownerId: number;
  scryfallId: string | undefined;
  pt: string | undefined;
  costPips?: readonly ManaCostPip[];
  landMana?: LandManaIndicator | null;
  dragging: boolean;
  selected: boolean;
  focusProps: HTMLAttributes<HTMLElement>;
  onPointerDown: (e: PointerEvent<HTMLElement>) => void;
  onContextMenu: (e: MouseEvent<HTMLElement>) => void;
  onDoubleClick: (e: MouseEvent<HTMLElement>) => void;
  /** Its place in the fanned hand on touch screens; absent for a straight row. */
  fan?: FanPose;
}

export default function HandCardTile({
  card,
  ownerId,
  scryfallId,
  pt,
  costPips,
  landMana,
  dragging,
  selected,
  focusProps,
  onPointerDown,
  onContextMenu,
  onDoubleClick,
  fan,
}: HandCardTileProps) {
  return (
    <div
      {...focusProps}
      className={`flex shrink-0 flex-col items-center gap-[2px] ${GAME_FOCUS_RING}${fan ? ' hand-fan-card' : ''}`}
      data-card
      data-zone="hand"
      {...TOUCH_PAN_X}
      data-card-id={card.id}
      data-selected={selected || undefined}
      data-card-owner={ownerId}
      data-card-zone={ZoneName.HAND}
      onPointerDown={onPointerDown}
      onContextMenu={onContextMenu}
      onDoubleClick={onDoubleClick}
      style={{
        touchAction: 'pan-x',
        cursor: 'grab',
        opacity: dragging ? 0 : 1,
        borderRadius: CARD_CORNER_RADIUS,
        // None on the first card, whose auto margin centres the fan.
        ...(fan?.overlap ? { marginLeft: fan.overlap } : undefined),
        // Above the card it overlaps, so a selection or focus ring is not hidden under its neighbour.
        ...(fan && (selected || dragging) ? { zIndex: 1 } : undefined),
      }}
    >
      {/* The turn is on the inside, so the tile itself (what a drag measures) keeps its upright box. */}
      <div
        className="flex flex-col items-center gap-[2px]"
        style={fan ? { transform: `rotate(${fan.rotate}deg)`, transformOrigin: '50% 100%' } : undefined}
      >
        <HandManaBar costPips={costPips} landMana={landMana} />
        <div
          style={{
            boxShadow: selected ? SELECTED_RING : undefined,
            borderRadius: CARD_CORNER_RADIUS,
          }}
        >
          <Card name={card.name} scryfallId={scryfallId} pt={pt} foil={card.foil} />
        </div>
      </div>
    </div>
  );
}
