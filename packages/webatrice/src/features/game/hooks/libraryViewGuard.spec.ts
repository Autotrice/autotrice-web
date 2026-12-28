import { ZoneName } from '@autotrice/sockatrice';

import { isStaleLibraryPick, refreshLibraryView } from './libraryViewGuard';

const view = (...names: string[]) => ({ revealedCards: names.map((name, id) => ({ id, name })) as never });

describe('isStaleLibraryPick', () => {
  it('accepts a card still at its position under the same name', () => {
    expect(isStaleLibraryPick(view('A', 'B'), [{ id: '1', name: 'B' }])).toBe(false);
  });

  it('flags a position that now holds a different card', () => {
    expect(isStaleLibraryPick(view('B', 'C'), [{ id: '1', name: 'B' }])).toBe(true);
  });

  it('flags a position the view no longer has', () => {
    expect(isStaleLibraryPick(view('A'), [{ id: '1', name: 'B' }])).toBe(true);
  });

  it('flags one stale card among several', () => {
    expect(isStaleLibraryPick(view('A', 'B'), [{ id: '0', name: 'A' }, { id: '1', name: 'X' }])).toBe(true);
  });

  it('has nothing to compare against without an open view, or without a name', () => {
    expect(isStaleLibraryPick({ revealedCards: undefined }, [{ id: '0', name: 'A' }])).toBe(false);
    expect(isStaleLibraryPick(view('A'), [{ id: '0' }])).toBe(false);
  });
});

describe('refreshLibraryView', () => {
  it('asks for the same number of top cards the view shows', () => {
    const dumpZone = vi.fn();
    refreshLibraryView(dumpZone, 3, 1, { ...view('A', 'B'), cardCount: 30, revealedIsReversed: false });
    expect(dumpZone).toHaveBeenCalledWith(3, { playerId: 1, zoneName: ZoneName.DECK, numberCards: 2, isReversed: false });
  });

  it('asks for the whole library when the view shows all of it', () => {
    const dumpZone = vi.fn();
    refreshLibraryView(dumpZone, 3, 1, { ...view('A', 'B'), cardCount: 2 });
    expect(dumpZone).toHaveBeenCalledWith(3, { playerId: 1, zoneName: ZoneName.DECK, numberCards: -1, isReversed: false });
  });

  it('forwards the failure handler to the dump', () => {
    const dumpZone = vi.fn();
    const onError = vi.fn();
    refreshLibraryView(dumpZone, 3, 1, { ...view('A'), cardCount: 30, revealedIsReversed: true }, onError);
    expect(dumpZone).toHaveBeenCalledWith(
      3,
      { playerId: 1, zoneName: ZoneName.DECK, numberCards: 1, isReversed: true },
      onError,
    );
  });
});
