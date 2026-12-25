import type { SeatDragSource } from '../../../hooks/seatDropPlan';

/**
 * Whether dropping this drag on its owner's battlefield casts it to the stack: a hand drag of cards none of which is
 * a known land while `playToStack` is on (unknown metadata goes to the stack, matching seatDropPlan).
 */
export function dragCastsToStack(drag: SeatDragSource | null, playToStack: boolean): boolean {
  return playToStack
    && drag != null
    && drag.zone === 'hand'
    && drag.cards.length > 0
    && drag.cards.every((card) => card.isLand !== true);
}
