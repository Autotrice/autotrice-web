import { describe, expect, it } from 'vitest';

import {
  abilityEffectInWords,
  abilityTextInWords,
  costManaTokens,
  costPartsInWords,
  costSelectorInWords,
  costTextInWords,
  formatAbilityCost,
  formatLogDescriptor,
} from '../../src';
import { logCaseDescriptors } from '../../src/common/gameLog/logCases.fixture';
import { translateEnglish as t } from '../../src/common/gameLog/translate';

describe('the built-in game log wording, through the package exports', () => {
  it('formats every pinned event into the text of its segments', () => {
    for (const descriptor of logCaseDescriptors()) {
      const line = formatLogDescriptor(descriptor);
      expect(line?.segments.map((segment) => segment.text).join('')).toBe(line?.text);
    }
  });

  it.each([
    ['1 T Sac<1/CARDNAME>', '{1}, {T}, Sacrifice Beacon'],
    ['2 B Discard<1/Card> PayLife<1>', '{2}{B}, Discard a card, Pay 1 life'],
    ['SubCounter<2/P1P1>', 'Remove 2 +1/+1 counters from Beacon'],
    ['tapXType<5/Elf>', 'Tap 5 untapped Elves you control'],
    ['ExileFromGrave<5/Card.Other/other>', 'Exile 5 other cards from your graveyard'],
    ['Return<2/Forest>', 'Return 2 Forests you control to their owners\' hands'],
    ['PutCardToLibFromHand<1/0/Card>', 'Put a card from your hand on the top of its owner\'s library'],
  ])('words the cost %s', (cost, words) => {
    expect(formatAbilityCost(cost, t, 'Beacon')).toBe(words);
  });

  it('words the costs inside prompts, selectors and ability labels', () => {
    const scripted = { cost: '1 T Sac<1/CARDNAME>', text: '1 T Sac<1/CARDNAME>: ChangeZone' };

    expect(abilityTextInWords(scripted, t, 'Beacon')).toBe('{1}, {T}, Sacrifice Beacon: Change zone');
    expect(abilityEffectInWords(scripted, t, 'Beacon')).toBe('Change zone');
    expect(costTextInWords('Pay PayLife<3>', t)).toBe('Pay 3 life');
    expect(costSelectorInWords('Artifact;Creature.Red', t)).toBe('artifact or red creature');
    expect(costManaTokens('3 B BP')).toBe('3 B {B/P}');
    expect(costPartsInWords('3 B Discard<1/Card>', t)).toBe('Discard a card');
  });
});
