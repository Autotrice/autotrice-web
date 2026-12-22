import {
  castableFaceNames,
  faceBasePT,
  faceChoiceCardId,
  graveCastFaceNames,
  isAdventureSpellFace,
  metaForFace,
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

describe('metaForFace', () => {
  const adventure = {
    typeLine: 'Creature — Knight // Sorcery — Adventure',
    tableRow: 2,
    pt: '3/2',
    text: 'both',
    faces: [
      { name: 'Knight', typeLine: 'Creature — Knight', power: '3', toughness: '2', text: 'front' },
      { name: 'Errand', typeLine: 'Sorcery — Adventure', text: 'back' },
    ],
  };

  it('reads the type line, text and P/T of the cast face and drops the whole card\'s table row', () => {
    expect(metaForFace(adventure, 'errand', 'Knight'))
      .toMatchObject({ typeLine: 'Sorcery — Adventure', text: 'back', tableRow: undefined, pt: undefined });
    expect(metaForFace(adventure, 'Knight', 'Knight'))
      .toMatchObject({ typeLine: 'Creature — Knight', text: 'front', tableRow: undefined, pt: '3/2' });
  });

  it('leaves the data alone without a face, or with one the card does not have', () => {
    expect(metaForFace(adventure, undefined, 'Knight')).toBe(adventure);
    expect(metaForFace(adventure, 'Other', 'Knight')).toBe(adventure);
    expect(metaForFace(undefined, 'Errand', 'Knight')).toBeUndefined();
  });

  it('splits the name and type line when there are no face records', () => {
    const { faces: _faces, ...xml } = adventure;
    expect(metaForFace(xml, 'Errand', 'Knight // Errand')).toMatchObject({ typeLine: 'Sorcery — Adventure', pt: undefined });
    expect(metaForFace(xml, 'Knight', 'Knight // Errand')).toMatchObject({ typeLine: 'Creature — Knight', pt: '3/2' });
  });

  it('knows the Adventure half from the creature half and from a card with no known face', () => {
    expect(isAdventureSpellFace(metaForFace(adventure, 'Errand', 'Knight'))).toBe(true);
    expect(isAdventureSpellFace(metaForFace(adventure, 'Knight', 'Knight'))).toBe(false);
    expect(isAdventureSpellFace(adventure)).toBe(false);
    expect(isAdventureSpellFace({ typeLine: 'Instant — Omen' })).toBe(false);
  });
});

describe('graveCastFaceNames', () => {
  it('lists the castable faces, and nothing when only one is a spell', () => {
    expect(graveCastFaceNames({ layout: 'split', faces })).toEqual(['Front', 'Back']);
    expect(graveCastFaceNames({
      layout: 'modal_dfc', faces: [{ name: 'Front', typeLine: 'Sorcery' }, { name: 'Back', typeLine: 'Land' }],
    })).toEqual([]);
    expect(graveCastFaceNames({ layout: 'transform', faces })).toEqual([]);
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
