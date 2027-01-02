import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import type { ScryfallCard } from '../../scryfall/types';
import { pickTokenPrinting, resetTokenArtCache, resolveTokenArt, tokenPrintingMatches, type TokenIdentity } from './tokenIdentity';

const fetchTokenPrintings = vi.hoisted(() => vi.fn());
vi.mock('../../scryfall/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../scryfall/client')>()),
  fetchTokenPrintings,
}));

// Forge token scripts are read at runtime from a Forge checkout (never copied into the repo):
// FORGE_TOKENSCRIPTS, or the tokenscripts folder beside FORGE_CARDSFOLDER. Skipped when neither is set.
const TOKENSCRIPTS = process.env.FORGE_TOKENSCRIPTS
  ?? (process.env.FORGE_CARDSFOLDER ? join(process.env.FORGE_CARDSFOLDER, '..', 'tokenscripts') : '');
const haveScripts = !!TOKENSCRIPTS && existsSync(join(TOKENSCRIPTS, 'w_1_1_human.txt'));

/**
 * What the server's Token effect sends for a script (rules::tokenAppearance
 * in libcockatrice_rules/token_effect.cpp): the script's name, PT, one colour
 * letter (`m` for several), and keywords then oracle text as the annotation.
 */
function serverTokenFromScript(file: string): TokenIdentity {
  const text = readFileSync(join(TOKENSCRIPTS, `${file}.txt`), 'utf8');
  const line = (key: string) => text.split(/\r?\n/).filter((l) => l.startsWith(`${key}:`)).map((l) => l.slice(key.length + 1));
  const letters: Record<string, string> = { white: 'w', blue: 'u', black: 'b', red: 'r', green: 'g' };
  const colors = (line('Colors')[0] ?? '').split(',').map((c) => letters[c.trim().toLowerCase()]).filter(Boolean);
  const keywords = line('K').join(', ');
  const oracle = (line('Oracle')[0] ?? '').trim();
  return {
    name: line('Name')[0],
    pt: line('PT')[0] ?? '',
    color: colors.length === 1 ? colors[0] : colors.length ? 'm' : '',
    annotation: [keywords, oracle].filter(Boolean).join('\n'),
  };
}

function token(id: string, fields: Partial<ScryfallCard>): ScryfallCard {
  return { id, name: 'Human', layout: 'token', type_line: 'Token Creature — Human', ...fields };
}

// Scryfall records (trimmed) as /cards/search returns them for the names involved.
const dinosaurTreasure: ScryfallCard = {
  id: 'f17-dino-treasure', name: 'Dinosaur // Treasure', layout: 'double_faced_token',
  type_line: 'Token Creature — Dinosaur // Token Artifact — Treasure',
  card_faces: [{ name: 'Dinosaur', power: '1', toughness: '1' }, { name: 'Treasure' }],
};
const treasure = token('fdn-treasure', {
  name: 'Treasure', type_line: 'Token Artifact — Treasure', colors: [],
  oracle_text: '{T}, Sacrifice this token: Add one mana of any color.',
});
const plainHuman = token('tinr-human', { power: '1', toughness: '1', colors: ['W'], oracle_text: '' });
const redHuman = token('tinr-human-red', { power: '1', toughness: '1', colors: ['R'], oracle_text: '' });
const lifelinkHuman = token('lifelink-human', { power: '1', toughness: '1', colors: ['W'], oracle_text: 'Lifelink' });
const wardHuman = token('twho-ward-human', {
  power: '1', toughness: '1', colors: ['W'],
  oracle_text: 'Ward {2} (Whenever this creature becomes the target of a spell or ability an opponent controls, '
    + 'counter it unless that player pays {2}.)',
});
const humanCleric = token('snc-human-cleric', {
  name: 'Human Cleric', type_line: 'Token Creature — Human Cleric', power: '2', toughness: '1', colors: ['R', 'W'],
  oracle_text: 'Lifelink, haste',
});

describe.skipIf(!haveScripts)('token identity from real Forge token scripts', () => {
  it('Smothering Tithe\'s Treasure (c_a_treasure_sac) never takes the Dinosaur // Treasure printing', () => {
    const tithe = serverTokenFromScript('c_a_treasure_sac');
    expect(tithe).toMatchObject({ name: 'Treasure Token', pt: '', color: '' });
    expect(tokenPrintingMatches(tithe, dinosaurTreasure)).toBe(false);
    expect(pickTokenPrinting(tithe, [dinosaurTreasure, treasure])?.id).toBe('fdn-treasure');
    expect(pickTokenPrinting(tithe, [dinosaurTreasure])).toBeUndefined();
  });

  it('a plain Human (w_1_1_human, Adeline) takes a plain white 1/1 Human before a lifelink or ward one', () => {
    const human = serverTokenFromScript('w_1_1_human');
    expect(human).toMatchObject({ name: 'Human Token', pt: '1/1', color: 'w', annotation: '' });
    expect(pickTokenPrinting(human, [lifelinkHuman, wardHuman, redHuman, plainHuman])?.id).toBe('tinr-human');
    expect(pickTokenPrinting(human, [wardHuman, lifelinkHuman, humanCleric])?.id).toBe('twho-ward-human');
  });

  it('a lifelink Human Cleric (Outlaws\' Merriment) stays distinct from the plain Human', () => {
    const cleric = serverTokenFromScript('rw_2_1_human_cleric_lifelink_haste');
    const human = serverTokenFromScript('w_1_1_human');
    expect(cleric).toMatchObject({ name: 'Human Cleric Token', pt: '2/1', color: 'm' });
    expect(pickTokenPrinting(cleric, [plainHuman, lifelinkHuman, humanCleric])?.id).toBe('snc-human-cleric');
    expect(tokenPrintingMatches(human, humanCleric)).toBe(false);
  });

  it('a ward Human (w_1_1_human_ward) takes the ward printing, not the plain one', () => {
    const ward = serverTokenFromScript('w_1_1_human_ward');
    expect(pickTokenPrinting(ward, [plainHuman, lifelinkHuman, wardHuman])?.id).toBe('twho-ward-human');
  });
});

describe('pickTokenPrinting', () => {
  // The Shapeshifter tokens Scryfall lists, and the real card of that name.
  const shifter = (id: string, pt: string, colors: string[], oracle_text = 'Changeling') => token(id, {
    name: 'Shapeshifter', type_line: 'Token Creature — Shapeshifter', colors, oracle_text,
    power: pt.split('/')[0], toughness: pt.split('/')[1],
  });
  const realCard: ScryfallCard = {
    id: 'real', name: 'Shapeshifter', layout: 'normal', type_line: 'Artifact Creature — Shapeshifter', colors: [],
  };
  const printings = [
    realCard, shifter('big', '3/2', []), shifter('deathtouch', '*/*', [], 'Changeling\nDeathtouch'),
    shifter('blue', '2/2', ['U']), shifter('small', '1/1', []),
  ];
  const sent: TokenIdentity = {
    name: 'Shapeshifter Token', pt: '1/1', color: '', types: 'Creature Shapeshifter',
    annotation: 'Changeling (This token is every creature type.)',
  };

  it('takes the token with the P/T and colour the server sent, never the real card', () => {
    expect(pickTokenPrinting(sent, printings)?.id).toBe('small');
    expect(pickTokenPrinting({ ...sent, pt: '2/2', color: 'u' }, printings)?.id).toBe('blue');
    expect(pickTokenPrinting(sent, [realCard])).toBeUndefined();
  });

  it('still shows the token of its colour when counters or effects changed its P/T', () => {
    expect(pickTokenPrinting({ ...sent, pt: '4/4', color: 'u' }, printings)?.id).toBe('blue');
  });

  it('prefers the printing with the types the server sent', () => {
    const artifactHuman = token('artifact', { type_line: 'Token Artifact Creature — Human', power: '2', toughness: '2', colors: ['W'] });
    const human: TokenIdentity = { name: 'Human Token', pt: '2/2', color: 'w', types: 'Creature Human' };
    expect(pickTokenPrinting(human, [artifactHuman, plainHuman])?.id).toBe('tinr-human');
  });

  it('takes a double-faced token only by its front face', () => {
    expect(pickTokenPrinting({ name: 'Dinosaur Token' }, [dinosaurTreasure])?.id).toBe('f17-dino-treasure');
    expect(pickTokenPrinting({ name: 'Treasure Token' }, [dinosaurTreasure])).toBeUndefined();
  });
});

describe('resolveTokenArt', () => {
  afterEach(() => {
    resetTokenArtCache();
    fetchTokenPrintings.mockReset();
  });

  it('returns the matching printing id, or null so the caller draws a generated token', async () => {
    fetchTokenPrintings.mockResolvedValue([dinosaurTreasure]);
    const tithe = { name: 'Treasure Token', pt: '', color: '', annotation: '{T}, Sacrifice this token: Add one mana of any color.' };
    await expect(resolveTokenArt(tithe)).resolves.toBeNull();
    fetchTokenPrintings.mockResolvedValue([plainHuman]);
    await expect(resolveTokenArt({ name: 'Human Token', pt: '1/1', color: 'w', annotation: '' })).resolves.toBe('tinr-human');
  });

  it('does not remember a failed fetch', async () => {
    const human = { name: 'Human Token', pt: '1/1', color: 'w', annotation: '' };
    fetchTokenPrintings.mockRejectedValueOnce(new Error('rate limited'));
    await expect(resolveTokenArt(human)).resolves.toBeNull();
    fetchTokenPrintings.mockResolvedValue([plainHuman]);
    await expect(resolveTokenArt(human)).resolves.toBe('tinr-human');
  });
});
