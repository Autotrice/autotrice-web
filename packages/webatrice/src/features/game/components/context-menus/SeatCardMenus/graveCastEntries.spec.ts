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

  it('matches a Harmonize keyword line with its cost', () => {
    expect(graveCastAbilities('Harmonize {3}{G}')).toEqual([{ kind: 'harmonize', labelKey: 'CardMenu.castHarmonize' }]);
  });

  it('matches a Mayhem keyword line with its cost', () => {
    expect(graveCastAbilities('Mayhem {1}{B}')).toEqual([{ kind: 'mayhem', labelKey: 'CardMenu.castMayhem' }]);
  });

  it('matches the keyword line with its reminder text', () => {
    expect(graveCastAbilities('Flashback {2}{R} (You may cast this card from your graveyard for its flashback cost.)'))
      .toHaveLength(1);
    expect(graveCastAbilities(
      'Harmonize {3}{G} (Each creature you tap while casting this spell pays for {1} or one mana of that creature\'s color.)',
    )).toEqual([{ kind: 'harmonize', labelKey: 'CardMenu.castHarmonize' }]);
    expect(graveCastAbilities(
      'Mayhem {1}{B} (You may cast this card from your graveyard for its mayhem cost if you discarded it this turn.)',
    )).toEqual([{ kind: 'mayhem', labelKey: 'CardMenu.castMayhem' }]);
  });

  it('lists all four keywords once each in a stable order', () => {
    expect(graveCastAbilities(
      'Mayhem {1}{B}\nHarmonize {3}{G}\nEscape {1}{B}\nFlashback {3}{B}\nHarmonize {3}{G}',
    )).toEqual([
      { kind: 'flashback', labelKey: 'CardMenu.castFlashback' },
      { kind: 'escape', labelKey: 'CardMenu.castEscape' },
      { kind: 'harmonize', labelKey: 'CardMenu.castHarmonize' },
      { kind: 'mayhem', labelKey: 'CardMenu.castMayhem' },
    ]);
  });

  it('does not match the keyword inside a sentence', () => {
    expect(graveCastAbilities('Flying\nWhen this creature enters, return target card with flashback')).toEqual([]);
    expect(graveCastAbilities('Flying\nWhen this creature enters, return target card with harmonize')).toEqual([]);
  });

  it('does not match the keyword inside another word', () => {
    expect(graveCastAbilities('Flashbacked {2}{R}')).toEqual([]);
    expect(graveCastAbilities('Mayhemed {1}{B}')).toEqual([]);
  });

  it('returns nothing without oracle text', () => {
    expect(graveCastAbilities(undefined)).toEqual([]);
    expect(graveCastAbilities('')).toEqual([]);
  });
});
