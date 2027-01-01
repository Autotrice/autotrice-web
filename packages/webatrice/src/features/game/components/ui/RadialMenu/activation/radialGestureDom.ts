import type { RadialPoint, RadialRect } from '../radialGeometry';
import { arrowCardAt } from '../../../../hooks/useArrowDrag';
import { swallowBrowserEvent } from '../../../../hooks/swallowBrowserEvent';
import { RADIAL_AFTER_GESTURE_MS } from './radialModes';
import type { RadialCardRef, ResolvedRadialSource } from './radialSources';

const CARD_SELECTOR = '[data-card-id][data-card-owner][data-card-zone]';
export const RING_SELECTOR = '[data-radial-menu]';

export interface CardHit {
  card: RadialCardRef;
  element: Element;
}

export function cardAt(target: EventTarget | null): CardHit | null {
  const element = target instanceof Element ? target.closest(CARD_SELECTOR) : null;
  const card = element ? arrowCardAt(element) : null;
  return card && element ? { card, element } : null;
}

/** Every element on the page showing this card. */
export const cardSelector = (card: RadialCardRef) =>
  `[data-card-id="${CSS.escape(String(card.cardId))}"][data-card-owner="${CSS.escape(String(card.playerId))}"]`
  + `[data-card-zone="${CSS.escape(card.zone)}"]`;

/** True when none of the first source's options is about tapping the card (there may be none at all). */
export const noTapChoice = (card: RadialCardRef, { source, options, primaryCount }: ResolvedRadialSource) =>
  options.slice(0, primaryCount).every((option) => source.asideFromTap?.(card, option));

export function rectOf(element: Element): RadialRect {
  const { left, top, width, height } = element.getBoundingClientRect();
  return { left, top, width, height };
}

export const pointOf = (event: { clientX: number; clientY: number }): RadialPoint => ({ x: event.clientX, y: event.clientY });

export const travelled = (a: RadialPoint, b: RadialPoint) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

export const swallow = (type: 'contextmenu' | 'click') => swallowBrowserEvent(type, RADIAL_AFTER_GESTURE_MS);

export type OpenedBy = 'drag' | 'touch' | 'click';
