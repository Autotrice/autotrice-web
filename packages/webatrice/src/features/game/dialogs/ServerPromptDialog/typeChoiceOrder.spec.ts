import { create } from '@bufbuild/protobuf';
import { ServerInfo_Prompt_OptionSchema, ServerInfo_PromptSchema } from '@cockatrice/sockatrice/generated';

import { countDeckCreatureTypes, isCreatureTypePrompt, orderTypeOptions } from './typeChoiceOrder';

const prompt = (text: string, labels: string[] = []) =>
  create(ServerInfo_PromptSchema, {
    text,
    options: labels.map((label) => create(ServerInfo_Prompt_OptionSchema, { label })),
  });

const lookups = (entries: Record<string, string>) =>
  new Map(Object.entries(entries).map(([name, typeLine]) => [name, { typeLine }]));

const options = (...labels: string[]) => labels.map((label) => create(ServerInfo_Prompt_OptionSchema, { label }));

describe('isCreatureTypePrompt', () => {
  it('is true for a creature-type choice with options', () => {
    expect(isCreatureTypePrompt(prompt('Choose a creature type', ['Elf']))).toBe(true);
  });

  it('is true for the type a card chooses as it enters', () => {
    expect(isCreatureTypePrompt(prompt('Choose a type for Cavern of Souls', ['Bird', 'Elf']))).toBe(true);
  });

  it('is false for a card-name choice', () => {
    expect(isCreatureTypePrompt(prompt('Choose a card name', ['Sol Ring']))).toBe(false);
  });

  it('is false for creature-type text without options', () => {
    expect(isCreatureTypePrompt(prompt('Choose a creature type'))).toBe(false);
  });

  it('is false for a color choice', () => {
    expect(isCreatureTypePrompt(prompt('Choose a color for Utopia Sprawl', ['White', 'Blue']))).toBe(false);
  });

  it('is false for a player pick', () => {
    expect(isCreatureTypePrompt(prompt('Choose a player', ['Alice', 'Bob']))).toBe(false);
  });
});

describe('countDeckCreatureTypes', () => {
  it('counts each subtype of a creature type line times the card quantity', () => {
    const counts = countDeckCreatureTypes(
      [{ name: 'Elvish Mystic', quantity: 3 }],
      [],
      lookups({ 'Elvish Mystic': 'Creature \u2014 Elf Wizard' }),
    );
    expect(counts.get('elf')).toBe(3);
    expect(counts.get('wizard')).toBe(3);
  });

  it('counts both faces of a double-faced card', () => {
    const counts = countDeckCreatureTypes(
      [{ name: 'Werewolf', quantity: 2 }],
      [],
      lookups({ Werewolf: 'Creature \u2014 Human // Creature \u2014 Werewolf' }),
    );
    expect(counts.get('human')).toBe(2);
    expect(counts.get('werewolf')).toBe(2);
  });

  it('ignores non-creature type lines', () => {
    const counts = countDeckCreatureTypes(
      [{ name: 'Sword', quantity: 2 }],
      [],
      lookups({ Sword: 'Artifact \u2014 Equipment' }),
    );
    expect(counts.size).toBe(0);
  });

  it('adds each battlefield name once', () => {
    const counts = countDeckCreatureTypes(
      [],
      ['Elvish Mystic', 'Elvish Mystic'],
      lookups({ 'Elvish Mystic': 'Creature \u2014 Elf Druid' }),
    );
    expect(counts.get('elf')).toBe(2);
    expect(counts.get('druid')).toBe(2);
  });
});

describe('orderTypeOptions', () => {
  it('puts counted options first by count, then the rest, keeping original indexes', () => {
    const ordered = orderTypeOptions(
      options('Goblin', 'Elf', 'Bird', 'Goblin Warrior'),
      new Map([['elf', 3], ['goblin', 1]]),
    );
    expect(ordered.map(({ option }) => option.label)).toEqual(['Elf', 'Goblin', 'Bird', 'Goblin Warrior']);
    expect(ordered.map(({ index }) => index)).toEqual([1, 0, 2, 3]);
  });

  it('keeps the server order for ties', () => {
    const ordered = orderTypeOptions(options('Bird', 'Elf', 'Zombie'), new Map([['zombie', 2], ['elf', 2]]));
    expect(ordered.map(({ option }) => option.label)).toEqual(['Elf', 'Zombie', 'Bird']);
    expect(ordered.map(({ index }) => index)).toEqual([1, 2, 0]);
  });

  it('returns the input order for an empty map', () => {
    const ordered = orderTypeOptions(options('Bird', 'Elf'), new Map());
    expect(ordered.map(({ option }) => option.label)).toEqual(['Bird', 'Elf']);
    expect(ordered.map(({ index }) => index)).toEqual([0, 1]);
  });
});
