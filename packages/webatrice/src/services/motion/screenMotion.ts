/**
 * Entrances for screens, dialogs and the board, played with the Web Animations API. They move with
 * the CSS `translate` and `scale` properties, which the app's own styles do not set, so an element
 * keeps its own transform and ends exactly as it was laid out.
 */

function canAnimate(element: Element | null | undefined): element is HTMLElement {
  return element != null && typeof (element as HTMLElement).animate === 'function';
}

/** A screen settling in: it fades up a few pixels. */
export function pageEnter(element: Element | null | undefined): Animation | null {
  if (!canAnimate(element)) {
    return null;
  }
  return element.animate([
    { opacity: 0, translate: '0 8px' },
    { opacity: 1, translate: '0 0' },
  ], { duration: 240, easing: 'cubic-bezier(0.2, 0.7, 0.3, 1)' });
}

/** A dialog opening: the backdrop fades in and the panel springs up from slightly small. */
export function dialogEnter(backdrop: Element | null | undefined, panel: Element | null | undefined): Animation[] {
  const played: Animation[] = [];
  if (canAnimate(backdrop)) {
    played.push(backdrop.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 180, easing: 'ease-out' }));
  }
  if (canAnimate(panel)) {
    played.push(panel.animate([
      { opacity: 0, scale: '0.94', translate: '0 10px' },
      { opacity: 1, scale: '1.01', translate: '0 -1px', offset: 0.7 },
      { opacity: 1, scale: '1', translate: '0 0' },
    ], { duration: 300, easing: 'cubic-bezier(0.2, 0.8, 0.3, 1)' }));
  }
  return played;
}

/** The game starting: each seat sweeps in, one after another. */
export function seatsEnter(seats: Element[]): Animation[] {
  return seats.filter(canAnimate).map((seat, index) => seat.animate([
    { opacity: 0, translate: '0 16px', scale: '0.98' },
    { opacity: 1, translate: '0 0', scale: '1' },
  ], { duration: 420, delay: index * 90, easing: 'cubic-bezier(0.2, 0.8, 0.3, 1)', fill: 'backwards' }));
}
