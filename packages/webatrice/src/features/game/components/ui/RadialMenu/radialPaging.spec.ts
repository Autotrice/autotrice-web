import { describe, expect, it } from 'vitest';

import type { RadialOption } from './radialMenu.types';
import { RADIAL_MORE_ID, pageOptions } from './radialPaging';

const chip = (n: number): RadialOption => ({ id: `c${n}`, label: `Chip ${n}`, icon: null, chip: true });
const orb = (id: string): RadialOption => ({ id, label: id, icon: null });
const chips = (count: number) => Array.from({ length: count }, (_, i) => chip(i + 1));
const ids = (options: RadialOption[]) => options.map((o) => o.id);

describe('pageOptions', () => {
  it('shows everything when there are at most six chips', () => {
    const all = [orb('W'), ...chips(6)];
    const shown = pageOptions(all, 0, 'More');
    expect(ids(shown.options)).toEqual(ids(all));
    expect(shown.pageCount).toBe(1);
  });

  it('shows five chips and "More" past six', () => {
    const shown = pageOptions(chips(7), 0, 'More');
    expect(ids(shown.options)).toEqual(['c1', 'c2', 'c3', 'c4', 'c5', RADIAL_MORE_ID]);
    expect(shown.options.at(-1)).toMatchObject({ label: 'More', chip: true });
    expect(shown.pageCount).toBe(2);
  });

  it('pages on and wraps from the last page back to the first', () => {
    expect(ids(pageOptions(chips(7), 1, 'More').options)).toEqual(['c6', 'c7', RADIAL_MORE_ID]);
    expect(pageOptions(chips(7), 2, 'More').page).toBe(0);
    expect(ids(pageOptions(chips(7), 2, 'More').options)).toEqual(['c1', 'c2', 'c3', 'c4', 'c5', RADIAL_MORE_ID]);
    expect(pageOptions(chips(7), -1, 'More').page).toBe(1);
  });

  it('keeps round options on every page, ahead of the chips', () => {
    const all = [orb('W'), ...chips(8), orb('U')];
    expect(ids(pageOptions(all, 1, 'More').options)).toEqual(['W', 'U', 'c6', 'c7', 'c8', RADIAL_MORE_ID]);
  });

  it('uses the label it is given', () => {
    expect(pageOptions(chips(9), 0, 'Mehr').options.at(-1)?.label).toBe('Mehr');
  });
});
