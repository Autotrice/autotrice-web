import { afterEach, describe, expect, it } from 'vitest';

import { cardAt, cardSelector, travelled } from './radialGestureDom';

afterEach(() => {
  document.body.innerHTML = '';
});

describe('radialGestureDom', () => {
  it('finds the card under a target, and that card again by its selector', () => {
    document.body.innerHTML = '<div data-card-id="7" data-card-owner="2" data-card-zone="table"><img></div>';
    const hit = cardAt(document.querySelector('img'));
    expect(hit?.card).toMatchObject({ cardId: 7, playerId: 2, zone: 'table' });
    expect(document.querySelector(cardSelector(hit!.card))).toBe(hit!.element);
    expect(cardAt(document.body)).toBeNull();
    expect(cardAt(null)).toBeNull();
  });

  it('measures how far a press has moved', () => {
    expect(travelled({ x: 3, y: 4 }, { x: 0, y: 0 })).toBe(7);
  });
});
