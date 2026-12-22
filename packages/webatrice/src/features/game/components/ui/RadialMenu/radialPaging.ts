import { RADIAL_MAX_CHIPS } from './radialGeometry';
import type { RadialOffer, RadialOption, RadialStep } from './radialMenu.types';

/** An offer as a step: a plain list of options has no caption. */
export function asRadialStep(offer: RadialOffer): RadialStep {
  return Array.isArray(offer) ? { options: offer } : offer;
}

/** Id of the chip that pages to the next set of chips. */
export const RADIAL_MORE_ID = '__more';

/** Chips per page when there are too many for one column: the "More" chip takes the last place. */
const CHIPS_PER_PAGE = RADIAL_MAX_CHIPS - 1;

export interface RadialPage {
  /** Round options first, then this page's chips (and "More" when there are several pages). */
  options: RadialOption[];
  /** The page actually shown (`page` wrapped into range). */
  page: number;
  pageCount: number;
}

/**
 * The options on show for one chip page. Up to `RADIAL_MAX_CHIPS` chips all show; beyond that the column holds
 * five chips plus a "More" chip, and the last page's "More" wraps to the first.
 */
export function pageOptions(all: readonly RadialOption[], page: number, moreLabel: string): RadialPage {
  const chips = all.filter((option) => option.chip);
  if (chips.length <= RADIAL_MAX_CHIPS) {
    return { options: [...all], page: 0, pageCount: 1 };
  }
  const pageCount = Math.ceil(chips.length / CHIPS_PER_PAGE);
  const shown = ((page % pageCount) + pageCount) % pageCount;
  const more: RadialOption = { id: RADIAL_MORE_ID, label: moreLabel, icon: null, chip: true };
  return {
    options: [
      ...all.filter((option) => !option.chip),
      ...chips.slice(shown * CHIPS_PER_PAGE, (shown + 1) * CHIPS_PER_PAGE),
      more,
    ],
    page: shown,
    pageCount,
  };
}
