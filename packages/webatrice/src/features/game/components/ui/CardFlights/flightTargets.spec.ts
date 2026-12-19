import { findCardElement, findPileElement, flightPileProps } from './flightTargets';
import { placeCard, placeElement } from './flightTestUtils';

const SMALL = { left: 0, top: 0, width: 10, height: 14 };

afterEach(() => {
  document.body.innerHTML = '';
});

describe('findCardElement', () => {
  it('finds the card in its owner\'s zone', () => {
    placeCard('7', 'hand', '2', SMALL);
    const mine = placeCard('7', 'hand', '1', SMALL);
    expect(findCardElement(document, 1, 'hand', 7)).toBe(mine);
  });

  it('finds a battlefield card under another owner when it is the only one with that id', () => {
    const stolen = placeCard('3', 'table', '2', SMALL);
    expect(findCardElement(document, 1, 'table', 3)).toBe(stolen);
  });

  it('finds nothing for a hidden card or an ambiguous id', () => {
    placeCard('3', 'table', '2', SMALL);
    placeCard('3', 'table', '3', SMALL);
    expect(findCardElement(document, 1, 'table', 3)).toBeNull();
    expect(findCardElement(document, 1, 'deck', -1)).toBeNull();
  });
});

describe('findPileElement', () => {
  it('prefers the pile that is on screen', () => {
    placeElement(flightPileProps(1, 'hand') as Record<string, string>, { left: 0, top: 0, width: 0, height: 0 });
    const shown = placeElement(flightPileProps(1, 'hand') as Record<string, string>, { left: 5, top: 5, width: 40, height: 20 });
    expect(findPileElement(document, 1, 'hand')).toBe(shown);
    expect(findPileElement(document, 2, 'hand')).toBeNull();
  });
});
