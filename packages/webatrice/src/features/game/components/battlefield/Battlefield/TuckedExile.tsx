import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { ZoneName } from '@autotrice/sockatrice';
import type { games } from '@autotrice/data';
import { isFoilFinish } from '@app/utils';

import { useCanActFor } from '../../ui/CardVisualStateContext';
import { useGameDialogsContext } from '../../ui/GameDialogsContext';
import { useActiveSeatDrag, useSeatDragSource } from '../../ui/SeatDragContext';
import Card from '../../ui/SeatCard/SeatCard';
import { CARD_CORNER_RADIUS, CARD_HEIGHT, CARD_WIDTH } from '../../ui/SeatCard/cardSize';

type ExiledTuck = games.ExiledTuck;

/** How much of each tucked card shows past the host's right edge, as a fraction of the card width. */
export const TUCK_PEEK_FRACTION = 0.09;
/** Past this many cards the rest sit at the last step: the strip stops growing. */
export const TUCK_MAX_STEPS = 4;

/** Distance a tucked card's strip reaches past the host's right edge, as a CSS length. */
export function tuckOffset(index: number): string {
  return `calc(${CARD_WIDTH} * ${TUCK_PEEK_FRACTION} * ${Math.min(index, TUCK_MAX_STEPS - 1) + 1})`;
}

function TuckedCard({ tuck, index, hostName }: { tuck: ExiledTuck; index: number; hostName: string }) {
  const { t } = useTranslation();
  const { card, ownerPlayerId } = tuck;
  const canActFor = useCanActFor();
  const { openSeatCardMenu } = useGameDialogsContext();
  const activeDrag = useActiveSeatDrag();
  // The card lives in its owner's exile, whichever battlefield it is drawn on: dragging it moves it out of that zone.
  const dragOptions = useMemo(
    () => ({ seatPlayerId: ownerPlayerId, zone: 'exile' as const, canMoveFor: canActFor }),
    [ownerPlayerId, canActFor],
  );
  const startDrag = useSeatDragSource(`tucked-exile-${ownerPlayerId}-${card.id}`, dragOptions);
  const id = String(card.id);
  const dragging = activeDrag?.zone === 'exile' && activeDrag.seatPlayerId === ownerPlayerId
    && activeDrag.cards.some((c) => c.id === id);
  const name = card.faceDown ? '' : card.name;

  return (
    <div
      data-tucked-exile=""
      data-card-id={id}
      data-card-owner={ownerPlayerId}
      data-card-zone={ZoneName.EXILE}
      aria-label={card.faceDown
        ? t('TuckedExile.faceDownLabel', { host: hostName })
        : t('TuckedExile.label', { name: card.name, host: hostName })}
      className="absolute ring-1 ring-accent/60 overflow-hidden"
      onPointerDown={(e) => {
        // This is the exile card, not the host: nothing below it may start the host's drag or selection.
        e.stopPropagation();
        if (e.button === 0) {
          startDrag(e, [{ id, name }]);
        }
      }}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        openSeatCardMenu({
          kind: 'pile',
          playerId: ownerPlayerId,
          zone: ZoneName.EXILE,
          cardId: id,
          cardName: name,
          x: e.clientX,
          y: e.clientY,
          viewCardIds: [id],
          columnCardIds: [id],
        });
      }}
      style={{
        left: tuckOffset(index),
        top: 0,
        width: CARD_WIDTH,
        height: CARD_HEIGHT,
        // Under the host's own face: only the strip past its edge shows.
        zIndex: -1 - index,
        borderRadius: CARD_CORNER_RADIUS,
        touchAction: 'none',
        cursor: 'grab',
        opacity: dragging ? 0 : 1,
      }}
    >
      <Card
        name={card.name}
        scryfallId={card.providerId || undefined}
        id={id}
        faceDown={card.faceDown}
        foil={!card.faceDown && isFoilFinish(card.foil) ? card.foil : undefined}
      />
    </div>
  );
}

/**
 * The cards a battlefield card has exiled, drawn as thin strips tucked under it, as at a real table. They are copies
 * of cards that still live in their owner's exile zone (and still count in its pile): hovering shows the card,
 * dragging or the context menu acts on the exile card. Drawn inside the host's own box, so the board does not reflow.
 */
export default function TuckedExile({ tucks, hostName }: { tucks: readonly ExiledTuck[]; hostName: string }) {
  return (
    <>
      {tucks.map((tuck, index) => (
        <TuckedCard key={`${tuck.ownerPlayerId}-${tuck.card.id}`} tuck={tuck} index={index} hostName={hostName} />
      ))}
    </>
  );
}
