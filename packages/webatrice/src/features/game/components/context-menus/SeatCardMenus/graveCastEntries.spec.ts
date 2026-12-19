import { graveCastAbilities } from './graveCastEntries';

describe('graveCastAbilities', () => {
  it('matches a Flashback keyword line with its cost', () => {
    expect(graveCastAbilities('Flashback {2}{R}')).toEqual([{ kind: 'flashback', labelKey: 'CardMenu.castFlashback' }]);
  });

  it('matches Escape even when the keyword carries a variant', () => {
    expect(graveCastAbilities('Escape-Delirium {3}{B}')).toEqual([{ kind: 'escape', labelKey: 'CardMenu.castEscape' }]);
  });

  it('lists both keywords once each in a stable order', () => {
    expect(graveCastAbilities('Escape {1}{B}, Exile two cards from your graveyard.\nFlashback {3}{B}')).toEqual([
      { kind: 'flashback', labelKey: 'CardMenu.castFlashback' },
      { kind: 'escape', labelKey: 'CardMenu.castEscape' },
    ]);
  });

  it('matches the keyword line with its reminder text', () => {
    expect(graveCastAbilities('Flashback {2}{R} (You may cast this card from your graveyard for its flashback cost.)'))
      .toHaveLength(1);
  });

  it('does not match the keyword inside a sentence', () => {
    expect(graveCastAbilities('Flying\nWhen this creature enters, return target card with flashback')).toEqual([]);
  });

  it('does not match the keyword inside another word', () => {
    expect(graveCastAbilities('Flashbacked {2}{R}')).toEqual([]);
  });

  it('returns nothing without oracle text', () => {
    expect(graveCastAbilities(undefined)).toEqual([]);
    expect(graveCastAbilities('')).toEqual([]);
  });
});
