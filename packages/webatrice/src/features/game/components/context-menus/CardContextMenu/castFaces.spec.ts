import {
  castableFaceNames,
  faceBasePT,
  faceChoiceCardId,
  shownFaceName,
  supportsActiveFace,
  withActiveFace,
} from './castFaces';

const faces = [{ name: 'Front' }, { name: 'Back' }];

describe('castableFaceNames', () => {
  it.each(['modal_dfc', 'adventure', 'split', 'omen', 'prepare'])('lists both faces of a %s card', (layout) => {
    expect(castableFaceNames({ layout, faces })).toEqual(['Front', 'Back']);
  });

  it('is empty for transform, normal and unknown cards', () => {
    expect(castableFaceNames({ layout: 'transform', faces })).toEqual([]);
    expect(castableFaceNames({ layout: 'normal' })).toEqual([]);
    expect(castableFaceNames(undefined)).toEqual([]);
    expect(castableFaceNames({ layout: 'modal_dfc', faces: [{ name: 'Front' }] })).toEqual([]);
  });
});

describe('shownFaceName', () => {
  it('shows the active face, else the card name', () => {
    expect(shownFaceName({ name: 'Front', activeFace: 'Back' })).toBe('Back');
    expect(shownFaceName({ name: 'Front' })).toBe('Front');
    expect(shownFaceName({ name: 'Front', activeFace: 'Back', faceDown: true })).toBe('Front');
  });
});

describe('faceBasePT', () => {
  const mdfcMeta = {
    pt: '2/2',
    faces: [
      { name: 'Pinnacle Monk', power: '2', toughness: '2' },
      { name: 'Mystic Peak' },
    ],
  };

  it('uses the named face P/T when present and returns undefined for a non-creature back face', () => {
    expect(faceBasePT(mdfcMeta)).toBe('2/2');
    expect(faceBasePT(mdfcMeta, 'Pinnacle Monk')).toBe('2/2');
    expect(faceBasePT(mdfcMeta, 'Mystic Peak')).toBeUndefined();
    expect(faceBasePT(mdfcMeta, 'Unknown')).toBe('2/2');
  });
});

describe('drag face choice', () => {
  const move = (over = {}) => ({
    startZone: 'hand',
    targetZone: 'stack',
    cardsToMove: { card: [{ cardId: 7 }] },
    ...over,
  });

  it('offers a choice for one face-up hand card dropped on the stack or battlefield', () => {
    expect(faceChoiceCardId(move(), 'hand', ['stack', 'table'])).toBe(7);
    expect(faceChoiceCardId(move({ targetZone: 'table' }), 'hand', ['stack', 'table'])).toBe(7);
  });

  it('offers none for other zones, several cards or face-down plays', () => {
    expect(faceChoiceCardId(move({ targetZone: 'grave' }), 'hand', ['stack', 'table'])).toBeUndefined();
    expect(faceChoiceCardId(move({ startZone: 'table' }), 'hand', ['stack', 'table'])).toBeUndefined();
    expect(faceChoiceCardId(move({ cardsToMove: { card: [{ cardId: 1 }, { cardId: 2 }] } }), 'hand', ['stack'])).toBeUndefined();
    expect(faceChoiceCardId(move({ cardsToMove: { card: [{ cardId: 1, faceDown: true }] } }), 'hand', ['stack'])).toBeUndefined();
  });

  it('sets the chosen face on the move and leaves the original untouched', () => {
    const original = move();
    const chosen = withActiveFace(original, 'Back');
    expect(chosen.cardsToMove.card).toEqual([{ cardId: 7, activeFace: 'Back' }]);
    expect(original.cardsToMove.card).toEqual([{ cardId: 7 }]);
  });

  it('needs capability bit 1', () => {
    expect(supportsActiveFace(2n)).toBe(true);
    expect(supportsActiveFace(1n)).toBe(false);
    expect(supportsActiveFace(undefined)).toBe(false);
  });
});
