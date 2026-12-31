import {
  canConfirmDiscard,
  discardCountFor,
  openingHandView,
  toggleDiscard,
  type OpeningHandInput,
} from './openingHand';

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
    ['the turn is unknown', { turnNumber: undefined }],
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

describe('discardCountFor', () => {
  it.each([
    [0, 0],
    [1, 1],
    [3, 3],
    [9, 7],
  ])('discardCountFor(%i) is %i', (mulligans, expected) => {
    expect(discardCountFor(mulligans)).toBe(expected);
  });
});

describe('toggleDiscard', () => {
  it('adds an id under the limit', () => {
    expect([...toggleDiscard(new Set(), 'a', 3)]).toEqual(['a']);
  });

  it('removes an id that is present', () => {
    expect([...toggleDiscard(new Set(['a', 'b']), 'a', 3)]).toEqual(['b']);
  });

  it('ignores a fourth id at the limit', () => {
    const selected = new Set(['a', 'b', 'c']);
    expect(toggleDiscard(selected, 'd', 3)).toBe(selected);
  });
});

describe('canConfirmDiscard', () => {
  it('is true only on an exact match', () => {
    expect(canConfirmDiscard(new Set(['a']), 1)).toBe(true);
    expect(canConfirmDiscard(new Set(), 1)).toBe(false);
    expect(canConfirmDiscard(new Set(['a', 'b']), 1)).toBe(false);
  });
});
