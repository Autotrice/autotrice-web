import { openingHandView, type OpeningHandInput } from './openingHand';

const BASE: OpeningHandInput = {
  started: true,
  isReplay: false,
  readOnly: false,
  hasLocalPlayer: true,
  rollOffShowing: false,
  handSize: 7,
  turnNumber: 1,
  kept: false,
};

describe('openingHandView', () => {
  it.each<[string, Partial<OpeningHandInput>]>([
    ['the game has not started', { started: false }],
    ['a replay', { isReplay: true }],
    ['a read-only view', { readOnly: true }],
    ['no local player', { hasLocalPlayer: false }],
    ['the roll-off is showing', { rollOffShowing: true }],
    ['the hand was already kept', { kept: true }],
    ['turn 2', { turnNumber: 2 }],
  ])('is hidden when %s', (_case, patch) => {
    expect(openingHandView({ ...BASE, ...patch })).toBe('hidden');
  });

  it('asks to draw an empty hand on turn 1', () => {
    expect(openingHandView({ ...BASE, handSize: 0 })).toBe('draw');
  });

  it('offers keep or mulligan for a seven-card hand', () => {
    expect(openingHandView({ ...BASE, handSize: 7 })).toBe('choose');
  });
});
