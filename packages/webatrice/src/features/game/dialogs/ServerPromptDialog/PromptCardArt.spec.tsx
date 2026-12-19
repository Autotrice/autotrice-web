import { create } from '@bufbuild/protobuf';
import { ServerInfo_PromptSchema } from '@cockatrice/sockatrice/generated';

import { promptCardName } from './PromptCardArt';

const prompt = (text: string, sourceCardName = '') => create(ServerInfo_PromptSchema, { text, sourceCardName });

describe('promptCardName', () => {
  it('prefers the card a Discover offer names over the source spell (#1751)', () => {
    expect(promptCardName(prompt(
      'Discover 4: cast Grizzly Bears without paying its mana cost, or put it into your hand?',
      'Pantlaza, Sun-Favored',
    ))).toBe('Grizzly Bears');
  });

  it('falls back to the source card for any other prompt', () => {
    expect(promptCardName(prompt('Choose a creature type', 'Cavern of Souls'))).toBe('Cavern of Souls');
  });

  it('has no card when the prompt names none', () => {
    expect(promptCardName(prompt('Pay 2?'))).toBeUndefined();
  });
});
