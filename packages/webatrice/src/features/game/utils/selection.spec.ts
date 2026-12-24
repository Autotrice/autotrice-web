import { applySelectionClick, isSelectAllKey, rangeBetween } from './selection';

const IDS = ['a', 'b', 'c', 'd', 'e'];
const set = (...ids: string[]) => new Set(ids);

describe('rangeBetween', () => {
  it('is inclusive and order independent', () => {
    expect(rangeBetween(IDS, 'b', 'd')).toEqual(['b', 'c', 'd']);
    expect(rangeBetween(IDS, 'd', 'b')).toEqual(['b', 'c', 'd']);
  });

  it('falls back to the target without a usable anchor, and to nothing for an unknown target', () => {
    expect(rangeBetween(IDS, null, 'c')).toEqual(['c']);
    expect(rangeBetween(IDS, 'zz', 'c')).toEqual(['c']);
    expect(rangeBetween(IDS, 'a', 'zz')).toEqual([]);
  });
});

describe('applySelectionClick', () => {
  it('plain click selects only the card and anchors on it', () => {
    expect(applySelectionClick(IDS, set('a', 'b'), 'a', 'c', { shift: false, toggle: false }))
      .toEqual({ ids: set('c'), anchor: 'c' });
  });

  it('ctrl click toggles a card in and out', () => {
    const added = applySelectionClick(IDS, set('a'), 'a', 'c', { shift: false, toggle: true });
    expect(added.ids).toEqual(set('a', 'c'));
    const removed = applySelectionClick(IDS, added.ids, added.anchor, 'a', { shift: false, toggle: true });
    expect(removed.ids).toEqual(set('c'));
  });

  it('shift click selects the range from the anchor and keeps the anchor', () => {
    const first = applySelectionClick(IDS, set('b'), 'b', 'e', { shift: true, toggle: false });
    expect(first).toEqual({ ids: set('b', 'c', 'd', 'e'), anchor: 'b' });
    const shrunk = applySelectionClick(IDS, first.ids, first.anchor, 'c', { shift: true, toggle: false });
    expect(shrunk.ids).toEqual(set('b', 'c'));
  });

  it('shift click without an anchor starts from the first selected card', () => {
    expect(applySelectionClick(IDS, set('c'), null, 'a', { shift: true, toggle: false }).ids).toEqual(set('a', 'b', 'c'));
  });
});

describe('applySelectionClick stale anchors', () => {
  it('ignores an anchor that is no longer in the list', () => {
    expect(applySelectionClick(IDS, set('c'), 'gone', 'e', { shift: true, toggle: false }).ids).toEqual(set('c', 'd', 'e'));
  });

  it('ignores an anchor left over from a cleared selection', () => {
    expect(applySelectionClick(IDS, set(), 'a', 'c', { shift: true, toggle: false })).toEqual({ ids: set('c'), anchor: 'c' });
  });
});

describe('isSelectAllKey', () => {
  const base = { key: 'a', ctrlKey: true, metaKey: false, shiftKey: false, altKey: false, target: null };
  it('matches ctrl/cmd+A only', () => {
    expect(isSelectAllKey(base)).toBe(true);
    expect(isSelectAllKey({ ...base, ctrlKey: false, metaKey: true })).toBe(true);
    expect(isSelectAllKey({ ...base, shiftKey: true })).toBe(false);
    expect(isSelectAllKey({ ...base, ctrlKey: false })).toBe(false);
  });

  it('leaves text fields to the browser', () => {
    expect(isSelectAllKey({ ...base, target: document.createElement('input') })).toBe(false);
  });
});
