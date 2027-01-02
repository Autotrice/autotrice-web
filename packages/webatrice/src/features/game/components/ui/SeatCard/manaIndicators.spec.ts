import { describe, expect, it, vi } from 'vitest';
import type { SeatCardMeta } from '../PlayerBoard/useSeatCardMetadata';
import * as landStatics from './landStatics';
import {
  landManaIndicatorsEqual,
  parseManaCostPips,
  resolveCardManaCost,
  stripReminderAndQuotedText,
  type LandBoardCard,
  type LandManaContext,
} from './manaIndicators';
import {
  deriveCommanderColorIdentity,
  hasSacrificeManaAbility,
  hasPaidTapManaAbility,
  hasSelfSacrificeManaAbility,
  makesColorForFree,
  manaGrantsOffBattlefield,
  manaMaySplit,
  freeManaAbilityFor,
  manaMustDiffer,
  mayHaveGrantedMana,
  metaWithoutPaidMana,
  paidManaPositions,
  parseChosenColorAnnotation,
  prepareLandManaBoard,
  resolveBattlefieldMana,
  resolveBattlefieldManaMap,
  resolveCounterManaAbility,
  resolveLandMana,
  resolveLandTapOptions,
  resolveLandTapSideEffect,
  resolveManaRestrictionNote,
  resolveTapManaEntries,
  resolveTapManaProduction,
} from './legacyManaFallback';

function makeCtx(
  entries: [string, SeatCardMeta][],
  overrides: Partial<LandManaContext> = {},
): LandManaContext {
  return {
    cardMetaByName: new Map(entries),
    ownBattlefield: [],
    opponentBattlefield: [],
    ...overrides,
  };
}

describe('parseManaCostPips', () => {
  it('parses generic, colored, colorless, snow, hybrid, twobrid, phyrexian, and split costs', () => {
    expect(parseManaCostPips('{2}{W}{U}')).toEqual([
      { kind: 'generic', label: '2' },
      { kind: 'color', color: 'W' },
      { kind: 'color', color: 'U' },
    ]);

    expect(parseManaCostPips('{X}{C}{S}{0}')).toEqual([
      { kind: 'generic', label: 'X' },
      { kind: 'colorless' },
      { kind: 'snow' },
      { kind: 'generic', label: '0' },
    ]);

    expect(parseManaCostPips('{W/U}{2/R}{G/P}{B/G/P}')).toEqual([
      { kind: 'hybrid', colors: ['W', 'U'] },
      { kind: 'hybrid', colors: ['C', 'R'], generic: '2' },
      { kind: 'phyrexian', colors: ['G'] },
      { kind: 'phyrexian', colors: ['B', 'G'] },
    ]);

    expect(parseManaCostPips('{1}{R} // {1}{U}')).toEqual([
      { kind: 'generic', label: '1' },
      { kind: 'color', color: 'R' },
      { kind: 'divider' },
      { kind: 'generic', label: '1' },
      { kind: 'color', color: 'U' },
    ]);
  });

  it('parses unbraced and mixed Cockatrice XML mana cost strings', () => {
    expect(parseManaCostPips('3RG')).toEqual([
      { kind: 'generic', label: '3' },
      { kind: 'color', color: 'R' },
      { kind: 'color', color: 'G' },
    ]);

    expect(parseManaCostPips('10GG')).toEqual([
      { kind: 'generic', label: '10' },
      { kind: 'color', color: 'G' },
      { kind: 'color', color: 'G' },
    ]);

    expect(parseManaCostPips('U')).toEqual([{ kind: 'color', color: 'U' }]);

    expect(parseManaCostPips('XRR')).toEqual([
      { kind: 'generic', label: 'X' },
      { kind: 'color', color: 'R' },
      { kind: 'color', color: 'R' },
    ]);

    expect(parseManaCostPips('1{G/U}2(2/W)B/G/P')).toEqual([
      { kind: 'generic', label: '1' },
      { kind: 'hybrid', colors: ['G', 'U'] },
      { kind: 'generic', label: '2' },
      { kind: 'hybrid', colors: ['C', 'W'], generic: '2' },
      { kind: 'phyrexian', colors: ['B', 'G'] },
    ]);

    expect(parseManaCostPips('1R // 1U')).toEqual([
      { kind: 'generic', label: '1' },
      { kind: 'color', color: 'R' },
      { kind: 'divider' },
      { kind: 'generic', label: '1' },
      { kind: 'color', color: 'U' },
    ]);
  });

  it('resolves active face mana cost for MDFCs', () => {
    const meta: SeatCardMeta = {
      typeLine: 'Sorcery // Land',
      faces: [
        { name: 'Bala Ged Recovery', manaCost: '{2}{G}', typeLine: 'Sorcery' },
        { name: 'Bala Ged Sanctuary', typeLine: 'Land', text: '{T}: Add {G}.' },
      ],
    };
    expect(resolveCardManaCost('Bala Ged Recovery', meta)).toEqual([
      { kind: 'generic', label: '2' },
      { kind: 'color', color: 'G' },
    ]);
    expect(resolveCardManaCost('Bala Ged Sanctuary', meta)).toEqual([]);
  });
});

describe('parseChosenColorAnnotation', () => {
  it('parses full words, symbols, and single letters', () => {
    expect(parseChosenColorAnnotation('Blue')).toBe('U');
    expect(parseChosenColorAnnotation('chosen: green')).toBe('G');
    expect(parseChosenColorAnnotation('{R}')).toBe('R');
    expect(parseChosenColorAnnotation('W')).toBe('W');
    expect(parseChosenColorAnnotation('token')).toBeNull();
  });
});

describe('resolveLandMana — static lands', () => {
  it('handles basics, shocks, triomes, pain lands, colorless utility lands, and fetchlands', () => {
    const forest: SeatCardMeta = { typeLine: 'Basic Land — Forest' };
    const fountain: SeatCardMeta = { typeLine: 'Land — Plains Island' };
    const triome: SeatCardMeta = { typeLine: 'Land — Plains Island Swamp' };
    const pain: SeatCardMeta = {
      typeLine: 'Land',
      text: '{T}: Add {C}.\n{T}, Pay 1 life: Add {W} or {U}.',
      producedMana: ['C', 'U', 'W'],
    };
    const reliquary: SeatCardMeta = {
      typeLine: 'Land',
      text: 'You have no maximum hand size.\n{T}: Add {C}.',
      producedMana: ['C'],
    };
    const fetchland: SeatCardMeta = {
      typeLine: 'Land',
      text: '{T}, Pay 1 life, Sacrifice Polluted Delta: Search your library for an Island or Swamp card.',
    };
    const ctx = makeCtx([
      ['Forest', forest],
      ['Hallowed Fountain', fountain],
      ['Raffine\'s Tower', triome],
      ['Adarkar Wastes', pain],
      ['Reliquary Tower', reliquary],
      ['Polluted Delta', fetchland],
    ]);

    expect(resolveLandMana({ name: 'Forest' }, forest, ctx)).toEqual({ colors: ['G'] });
    expect(resolveLandMana({ name: 'Hallowed Fountain' }, fountain, ctx)).toEqual({ colors: ['W', 'U'] });
    expect(resolveLandMana({ name: 'Raffine\'s Tower' }, triome, ctx)).toEqual({ colors: ['W', 'U', 'B'] });
    // Pain lands display their colored slices without cluttering with C.
    expect(resolveLandMana({ name: 'Adarkar Wastes' }, pain, ctx)).toEqual({ colors: ['W', 'U'] });
    expect(resolveLandMana({ name: 'Reliquary Tower' }, reliquary, ctx)).toEqual({ colors: ['C'] });
    expect(resolveLandMana({ name: 'Polluted Delta' }, fetchland, ctx)).toBeNull();
  });

  it('suppresses indicators on face-down cards and non-lands', () => {
    const forest: SeatCardMeta = { typeLine: 'Basic Land — Forest' };
    const bear: SeatCardMeta = { typeLine: 'Creature — Bear', manaCost: '{1}{G}' };
    const ctx = makeCtx([['Forest', forest], ['Grizzly Bears', bear]]);

    expect(resolveLandMana({ name: 'Forest', faceDown: true }, forest, ctx)).toBeNull();
    expect(resolveLandMana({ name: 'Grizzly Bears' }, bear, ctx)).toBeNull();
  });

  it('knows a basic land by its name when the card data has not loaded', () => {
    const ctx = makeCtx([]);

    expect(resolveLandMana({ name: 'Forest' }, undefined, ctx)).toEqual({ colors: ['G'] });
    expect(resolveLandMana({ name: 'Swamp' }, { typeLine: '' }, ctx)).toEqual({ colors: ['B'] });
    expect(resolveLandTapOptions({ name: 'Island' }, undefined, ctx)).toEqual(['U']);
    expect(resolveLandMana({ name: 'Wastes' }, undefined, ctx)).toEqual({ colors: ['C'] });
    expect(resolveLandMana({ name: 'Snow-Covered Forest' }, undefined, ctx)).toEqual({ colors: ['G'] });
    // A name that is not a basic land still resolves to nothing unknown.
    expect(resolveLandMana({ name: 'Grizzly Bears' }, undefined, ctx)).toBeNull();
  });
});

describe('resolveLandMana — dynamic lands', () => {
  it('resolves Command Tower using commander color identity (and Opal Palace colorless fallback)', () => {
    const tower: SeatCardMeta = {
      typeLine: 'Land',
      text: '{T}: Add one mana of any color in your commander\'s color identity.',
    };
    const opal: SeatCardMeta = {
      typeLine: 'Land',
      text: '{T}: Add {C}.\n{1}, {T}: Add one mana of any color in your commander\'s color identity.',
    };

    const atraxaCtx = makeCtx([['Command Tower', tower]], { commanderColorIdentity: ['W', 'U', 'B', 'G'] });
    expect(resolveLandMana({ name: 'Command Tower' }, tower, atraxaCtx)).toEqual({
      colors: ['W', 'U', 'B', 'G'],
      dynamic: true,
    });

    const kozilekCtx = makeCtx([['Command Tower', tower], ['Opal Palace', opal]], { commanderColorIdentity: [] });
    expect(resolveLandMana({ name: 'Command Tower' }, tower, kozilekCtx)).toEqual({
      colors: [],
      dynamic: true,
    });
    expect(resolveLandMana({ name: 'Opal Palace' }, opal, kozilekCtx)).toEqual({
      colors: ['C'],
      dynamic: true,
    });

    const unknownCtx = makeCtx([['Command Tower', tower]]);
    expect(resolveLandMana({ name: 'Command Tower' }, tower, unknownCtx)).toEqual({
      colors: ['W', 'U', 'B', 'R', 'G'],
      dynamic: true,
    });
  });

  it('resolves Exotic Orchard from opponent lands without infinite recursion', () => {
    const orchard: SeatCardMeta = {
      typeLine: 'Land',
      text: '{T}: Add one mana of any color that a land an opponent controls could produce.',
    };
    const grave: SeatCardMeta = { typeLine: 'Land — Island Swamp' };
    const forest: SeatCardMeta = { typeLine: 'Basic Land — Forest' };

    const emptyCtx = makeCtx([['Exotic Orchard', orchard]]);
    expect(resolveLandMana({ name: 'Exotic Orchard' }, orchard, emptyCtx)).toEqual({
      colors: [],
      dynamic: true,
    });

    const liveCtx = makeCtx(
      [
        ['Exotic Orchard', orchard],
        ['Watery Grave', grave],
        ['Forest', forest],
      ],
      {
        opponentBattlefield: [
          { name: 'Watery Grave' },
          { name: 'Forest' },
          { name: 'Exotic Orchard' },
        ],
      },
    );
    expect(resolveLandMana({ name: 'Exotic Orchard' }, orchard, liveCtx)).toEqual({
      colors: ['U', 'B', 'G'],
      dynamic: true,
    });
  });

  it('resolves Reflecting Pool from own other lands', () => {
    const pool: SeatCardMeta = {
      typeLine: 'Land',
      text: '{T}: Add one mana of any type that a land you control could produce.',
    };
    const vents: SeatCardMeta = { typeLine: 'Land — Island Mountain' };
    const plains: SeatCardMeta = { typeLine: 'Basic Land — Plains' };
    const ctx = makeCtx(
      [
        ['Reflecting Pool', pool],
        ['Steam Vents', vents],
        ['Plains', plains],
      ],
      {
        ownBattlefield: [
          { id: '1', name: 'Reflecting Pool' },
          { id: '2', name: 'Steam Vents' },
          { id: '3', name: 'Plains' },
        ],
      },
    );
    expect(resolveLandMana({ id: '1', name: 'Reflecting Pool' }, pool, ctx)).toEqual({
      colors: ['W', 'U', 'R'],
      dynamic: true,
    });
  });

  it('resolves Thriving lands from annotation, 2-color commander identity, or wildcard fallback', () => {
    const thriving: SeatCardMeta = {
      typeLine: 'Land',
      text: 'As Thriving Heath enters, choose a color other than white.\n{T}: Add {W} or one mana of the chosen color.',
    };

    const annotatedCtx = makeCtx([['Thriving Heath', thriving]]);
    expect(resolveLandMana({ name: 'Thriving Heath', annotation: 'Green' }, thriving, annotatedCtx)).toEqual({
      colors: ['W', 'G'],
      dynamic: true,
    });

    const azoriusCtx = makeCtx([['Thriving Heath', thriving]], { commanderColorIdentity: ['W', 'U'] });
    expect(resolveLandMana({ name: 'Thriving Heath' }, thriving, azoriusCtx)).toEqual({
      colors: ['W', 'U'],
      dynamic: true,
    });

    const threeColorCtx = makeCtx([['Thriving Heath', thriving]], { commanderColorIdentity: ['W', 'U', 'R'] });
    expect(resolveLandMana({ name: 'Thriving Heath' }, thriving, threeColorCtx)).toEqual({
      colors: ['W'],
      hasDynamicWildcard: true,
      dynamic: true,
    });
  });

  it('resolves Tainted lands, Verge lands, and Spire of Industry conditionally', () => {
    const tainted: SeatCardMeta = {
      typeLine: 'Land',
      text: '{T}: Add {C}.\n{T}: Add {W} or {B}. Activate only if you control a Swamp.',
    };
    const verge: SeatCardMeta = {
      typeLine: 'Land',
      text: '{T}: Add {W}.\n{T}: Add {U}. Activate only if you control a Plains or an Island.',
    };
    const spire: SeatCardMeta = {
      typeLine: 'Land',
      text: '{T}: Add {C}.\n{T}, Pay 1 life: Add one mana of any color. Activate only if you control an artifact.',
    };
    const swamp: SeatCardMeta = { typeLine: 'Basic Land — Swamp' };
    const island: SeatCardMeta = { typeLine: 'Basic Land — Island' };
    const solRing: SeatCardMeta = { typeLine: 'Artifact', manaCost: '{1}' };

    const entries: [string, SeatCardMeta][] = [
      ['Tainted Field', tainted],
      ['Floodfarm Verge', verge],
      ['Spire of Industry', spire],
      ['Swamp', swamp],
      ['Island', island],
      ['Sol Ring', solRing],
    ];

    const bareCtx = makeCtx(entries, { ownBattlefield: [{ name: 'Tainted Field' }] });
    expect(resolveLandMana({ name: 'Tainted Field' }, tainted, bareCtx)).toEqual({ colors: ['C'], dynamic: true });
    expect(resolveLandMana({ name: 'Floodfarm Verge' }, verge, bareCtx)).toEqual({ colors: ['W'], dynamic: true });
    expect(resolveLandMana({ name: 'Spire of Industry' }, spire, bareCtx)).toEqual({ colors: ['C'], dynamic: true });

    const enabledCtx = makeCtx(entries, {
      ownBattlefield: [{ name: 'Swamp' }, { name: 'Island' }, { name: 'Sol Ring' }],
    });
    expect(resolveLandMana({ name: 'Tainted Field' }, tainted, enabledCtx)).toEqual({ colors: ['W', 'B'], dynamic: true });
    expect(resolveLandMana({ name: 'Floodfarm Verge' }, verge, enabledCtx)).toEqual({ colors: ['W', 'U'], dynamic: true });
    expect(resolveLandMana({ name: 'Spire of Industry' }, spire, enabledCtx)).toEqual({
      colors: ['W', 'U', 'B', 'R', 'G'],
      dynamic: true,
    });
  });

  it('applies Urborg, Yavimaya, Chromatic Lantern, Blood Moon, and attached land auras', () => {
    const island: SeatCardMeta = { typeLine: 'Basic Land — Island' };
    const fountain: SeatCardMeta = { typeLine: 'Land — Plains Island' };
    const fetchland: SeatCardMeta = { typeLine: 'Land', text: '{T}, Sacrifice: Search.' };
    const urborg: SeatCardMeta = {
      typeLine: 'Legendary Land', text: 'Each land is a Swamp in addition to its other land types.',
    };
    const bloodMoon: SeatCardMeta = { typeLine: 'Enchantment', text: 'Nonbasic lands are Mountains.' };
    const lantern: SeatCardMeta = {
      typeLine: 'Artifact', text: 'Lands you control have "{T}: Add one mana of any color."\n{T}: Add one mana of any color.',
    };
    const utopia: SeatCardMeta = {
      typeLine: 'Enchantment — Aura',
      text: 'Enchant Forest\nWhenever enchanted Forest is tapped for mana, its controller adds an additional one mana of the chosen color.',
    };
    const spreadingSeas: SeatCardMeta = { typeLine: 'Enchantment — Aura', text: 'Enchant land\nEnchanted land is an Island.' };

    const entries: [string, SeatCardMeta][] = [
      ['Island', island],
      ['Hallowed Fountain', fountain],
      ['Polluted Delta', fetchland],
      ['Urborg, Tomb of Yawgmoth', urborg],
      ['Blood Moon', bloodMoon],
      ['Chromatic Lantern', lantern],
      ['Utopia Sprawl', utopia],
      ['Spreading Seas', spreadingSeas],
    ];

    // Opponent's Urborg lets your fetchland tap for B and Island tap for U/B.
    const urborgCtx = makeCtx(entries, { opponentBattlefield: [{ name: 'Urborg, Tomb of Yawgmoth' }] });
    expect(resolveLandMana({ name: 'Polluted Delta' }, fetchland, urborgCtx)).toEqual({ colors: ['B'] });
    expect(resolveLandMana({ name: 'Island' }, island, urborgCtx)).toEqual({ colors: ['U', 'B'] });

    // Blood Moon turns nonbasic Hallowed Fountain into Mountain (R), leaving basic Island alone.
    const moonCtx = makeCtx(entries, { opponentBattlefield: [{ name: 'Blood Moon' }] });
    expect(resolveLandMana({ name: 'Hallowed Fountain' }, fountain, moonCtx)).toEqual({ colors: ['R'], dynamic: true });
    expect(resolveLandMana({ name: 'Island' }, island, moonCtx)).toEqual({ colors: ['U'] });

    // Chromatic Lantern turns own lands into WUBRG.
    const lanternCtx = makeCtx(entries, { ownBattlefield: [{ name: 'Chromatic Lantern' }] });
    expect(resolveLandMana({ name: 'Island' }, island, lanternCtx)).toEqual({ colors: ['W', 'U', 'B', 'R', 'G'] });

    // Attached Utopia Sprawl with annotation adds chosen color; Spreading Seas overrides to U.
    const auraCtx = makeCtx(entries, {
      ownPlayerId: 1,
      ownBattlefield: [
        { id: '10', name: 'Island' },
        { id: '11', name: 'Utopia Sprawl', annotation: 'Red', attachTargetCardId: 10, attachTargetPlayerId: 1 },
        { id: '20', name: 'Hallowed Fountain' },
        { id: '21', name: 'Spreading Seas', attachTargetCardId: 20, attachTargetPlayerId: 1 },
      ],
    });
    expect(resolveLandMana({ id: '10', name: 'Island' }, island, auraCtx)).toEqual({ colors: ['U', 'R'] });
    expect(resolveLandMana({ id: '20', name: 'Hallowed Fountain' }, fountain, auraCtx)).toEqual({ colors: ['U'], dynamic: true });
  });

  it('derives commander color identity from deck commanders and command zone cards', () => {
    const meta = new Map<string, SeatCardMeta>([
      ['Atraxa', { typeLine: 'Legendary Creature', colorIdentity: ['G', 'W', 'U', 'B'] }],
    ]);
    expect(
      deriveCommanderColorIdentity(
        [{ name: 'Atraxa', scryfallId: '', sideboard: false, commander: true }],
        [],
        meta,
      ),
    ).toEqual(['W', 'U', 'B', 'G']);
    expect(deriveCommanderColorIdentity([], [], meta)).toBeUndefined();
  });
});

describe('makesColorForFree', () => {
  const free = (text: string | undefined, typeLine = 'Land') =>
    (['W', 'U', 'C'] as const).filter((color) => makesColorForFree({ name: 'Test Land' }, { typeLine, text }, color));

  it.each([
    ['a basic', '({T}: Add {W}.)', ['W', 'U', 'C'], 'Basic Land — Plains'],
    ['a painland', '{T}: Add {C}.\n{T}: Add {W} or {U}. Test Land deals 1 damage to you.', ['C']],
    [
      'Nykthos',
      '{T}: Add {C}.\n{2}, {T}: Choose a color. Add an amount of mana of that color equal to your devotion to that color.',
      ['C'],
    ],
    ['Shimmering Grotto', '{T}: Add {C}.\n{1}, {T}: Add one mana of any color.', ['C']],
    ['Mana Confluence', '{T}, Pay 1 life: Add one mana of any color.', ['C']],
    ['City of Brass', 'Whenever this land becomes tapped, it deals 1 damage to you.\n{T}: Add one mana of any color.', []],
    ['Ancient Tomb', '{T}: Add {C}{C}. Test Land deals 2 damage to you.', ['W', 'U']],
    ['a restricted land', '{T}: Add {C}.\n{T}: Add one mana of any color. Spend this mana only to cast a creature spell.', ['W', 'U', 'C']],
    ['a shock land', '({T}: Add {W} or {U}.)\nAs this land enters, you may pay 2 life. If you don\'t, it enters tapped.', ['W', 'U', 'C']],
    ['a card with no text read', undefined, []],
  ] as [string, string | undefined, string[], string?][])('%s', (_name, text, colors, typeLine) => {
    // Colours the card does not make at all cost nothing either: the caller only asks about the ones it offers.
    expect(free(text, typeLine)).toEqual(colors);
  });
});

describe('resolveLandTapOptions', () => {
  it('includes C for pain lands, expands wildcard lands to WUBRG, and returns [] for non-mana lands', () => {
    const forest: SeatCardMeta = { typeLine: 'Basic Land — Forest' };
    const pain: SeatCardMeta = {
      typeLine: 'Land',
      text: '{T}: Add {C}.\n{T}, Pay 1 life: Add {W} or {U}.',
      producedMana: ['C', 'U', 'W'],
    };
    const thriving: SeatCardMeta = {
      typeLine: 'Land',
      text: 'As Thriving Heath enters, choose a color other than white.\n{T}: Add {W} or one mana of the chosen color.',
    };
    const fetchland: SeatCardMeta = {
      typeLine: 'Land',
      text: '{T}, Pay 1 life, Sacrifice Polluted Delta: Search your library for an Island or Swamp card.',
    };
    const bloodMoon: SeatCardMeta = { typeLine: 'Enchantment', text: 'Nonbasic lands are Mountains.' };
    const ctx = makeCtx([
      ['Forest', forest],
      ['Adarkar Wastes', pain],
      ['Thriving Heath', thriving],
      ['Polluted Delta', fetchland],
      ['Blood Moon', bloodMoon],
    ]);

    expect(resolveLandTapOptions({ name: 'Forest' }, forest, ctx)).toEqual(['G']);
    expect(resolveLandTapOptions({ name: 'Adarkar Wastes' }, pain, ctx)).toEqual(['W', 'U', 'C']);
    expect(resolveLandTapOptions({ name: 'Thriving Heath' }, thriving, ctx)).toEqual(['W', 'U', 'B', 'R', 'G']);
    expect(resolveLandTapOptions({ name: 'Polluted Delta' }, fetchland, ctx)).toEqual([]);

    // Under Blood Moon, nonbasic Adarkar Wastes only produces R (no C option).
    const moonCtx = makeCtx(
      [['Adarkar Wastes', pain], ['Blood Moon', bloodMoon]],
      { opponentBattlefield: [{ name: 'Blood Moon' }] },
    );
    expect(resolveLandTapOptions({ name: 'Adarkar Wastes' }, pain, moonCtx)).toEqual(['R']);
  });
});

describe('mana rocks, mana dorks, and multi-mana lands', () => {
  it('resolves all Tom Bombadil mana rocks and dorks accurately', () => {
    const solRing: SeatCardMeta = { typeLine: 'Artifact', manaCost: '{1}', text: '{T}: Add {C}{C}.' };
    const arcaneSignet: SeatCardMeta = {
      typeLine: 'Artifact',
      manaCost: '{2}',
      text: '{T}: Add one mana of any color in your commander\'s color identity.',
    };
    const fellwar: SeatCardMeta = {
      typeLine: 'Artifact',
      manaCost: '{2}',
      text: '{T}: Add one mana of any color that a land an opponent controls could produce.',
    };
    const birds: SeatCardMeta = {
      typeLine: 'Creature — Bird',
      manaCost: '{G}',
      colors: ['G'],
      text: 'Flying\n{T}: Add one mana of any color.',
    };
    const halfling: SeatCardMeta = {
      typeLine: 'Creature — Halfling Citizen',
      manaCost: '{G}',
      colors: ['G'],
      text: '{T}: Add {C}.\n{T}: Add one mana of any color. '
        + 'Spend this mana only to cast a legendary spell, and that spell can\'t be countered.',
    };
    const bloomTender: SeatCardMeta = {
      typeLine: 'Creature — Elf Druid',
      manaCost: '{1}{G}',
      colors: ['G'],
      text: '{T}: For each color among permanents you control, add one mana of that color.',
    };
    const faeburrow: SeatCardMeta = {
      typeLine: 'Creature — Treefolk Druid',
      manaCost: '{1}{G}{W}',
      colors: ['G', 'W'],
      text: 'Vigilance\n{T}: For each color among permanents you control, add one mana of that color.',
    };
    const sanctumWeaver: SeatCardMeta = {
      typeLine: 'Enchantment Creature — Dryad',
      manaCost: '{1}{G}',
      colors: ['G'],
      text: '{T}: Add X mana of any one color, where X is the number of enchantments you control.',
    };
    const saga: SeatCardMeta = {
      typeLine: 'Enchantment — Saga',
      manaCost: '{1}{U}',
      colors: ['U'],
    };
    const powerConduit: SeatCardMeta = {
      typeLine: 'Artifact',
      manaCost: '{2}',
      text: '{T}, Remove a counter from a permanent you control: Put a charge counter on target artifact.',
    };
    const treasure: SeatCardMeta = {
      typeLine: 'Token Artifact — Treasure',
      text: '{T}, Sacrifice this artifact: Add one mana of any color.',
    };
    const oppIsland: SeatCardMeta = { typeLine: 'Basic Land — Island' };
    const oppSwamp: SeatCardMeta = { typeLine: 'Basic Land — Swamp' };

    const entries: [string, SeatCardMeta][] = [
      ['Sol Ring', solRing],
      ['Arcane Signet', arcaneSignet],
      ['Fellwar Stone', fellwar],
      ['Birds of Paradise', birds],
      ['Delighted Halfling', halfling],
      ['Bloom Tender', bloomTender],
      ['Faeburrow Elder', faeburrow],
      ['Sanctum Weaver', sanctumWeaver],
      ['Medomai\'s Prophecy', saga],
      ['Power Conduit', powerConduit],
      ['Treasure Token', treasure],
      ['Island', oppIsland],
      ['Swamp', oppSwamp],
    ];

    const ctx = makeCtx(entries, {
      commanderColorIdentity: ['W', 'U', 'B', 'R', 'G'],
      ownBattlefield: [
        { id: '1', name: 'Sanctum Weaver' },
        { id: '2', name: 'Medomai\'s Prophecy' },
        { id: '3', name: 'Faeburrow Elder' },
        { id: '4', name: 'Bloom Tender' },
      ],
      opponentBattlefield: [
        { name: 'Island' },
        { name: 'Swamp' },
      ],
    });

    // Sol Ring -> +2 C
    expect(resolveBattlefieldMana({ name: 'Sol Ring' }, solRing, ctx)).toEqual({ colors: ['C'], amount: 2 });
    expect(resolveTapManaProduction({ name: 'Sol Ring' }, solRing, ctx)).toEqual({
      mode: 'choose',
      options: ['C'],
      amount: 2,
    });

    // Arcane Signet -> WUBRG commander identity
    expect(resolveBattlefieldMana({ name: 'Arcane Signet' }, arcaneSignet, ctx)).toEqual({
      colors: ['W', 'U', 'B', 'R', 'G'],
      dynamic: true,
    });
    expect(resolveTapManaProduction({ name: 'Arcane Signet' }, arcaneSignet, ctx)).toEqual({
      mode: 'choose',
      options: ['W', 'U', 'B', 'R', 'G'],
      amount: 1,
    });

    // Fellwar Stone -> opponent lands (U, B)
    expect(resolveBattlefieldMana({ name: 'Fellwar Stone' }, fellwar, ctx)).toEqual({
      colors: ['U', 'B'],
      dynamic: true,
    });
    expect(resolveTapManaProduction({ name: 'Fellwar Stone' }, fellwar, ctx)).toEqual({
      mode: 'choose',
      options: ['U', 'B'],
      amount: 1,
    });

    // Birds of Paradise -> WUBRG; Delighted Halfling -> WUBRG + C
    expect(resolveTapManaProduction({ name: 'Birds of Paradise' }, birds, ctx)).toEqual({
      mode: 'choose',
      options: ['W', 'U', 'B', 'R', 'G'],
      amount: 1,
    });
    expect(resolveTapManaProduction({ name: 'Delighted Halfling' }, halfling, ctx)).toEqual({
      mode: 'choose',
      options: ['W', 'U', 'B', 'R', 'G', 'C'],
      amount: 1,
    });

    // Bloom Tender / Faeburrow Elder -> adds ALL permanent colors (W, U, G) simultaneously
    expect(resolveBattlefieldMana({ id: '4', name: 'Bloom Tender' }, bloomTender, ctx)).toEqual({
      colors: ['W', 'U', 'G'],
      dynamic: true,
    });
    expect(resolveTapManaProduction({ id: '4', name: 'Bloom Tender' }, bloomTender, ctx)).toEqual({
      mode: 'all',
      options: ['W', 'U', 'G'],
      amount: 1,
    });

    // Sanctum Weaver -> 2 enchantments (Sanctum Weaver + Medomai's Prophecy) -> choose 1 color for +2 mana
    expect(resolveBattlefieldMana({ id: '1', name: 'Sanctum Weaver' }, sanctumWeaver, ctx)).toEqual({
      colors: ['W', 'U', 'B', 'R', 'G'],
      dynamic: true,
      amount: 2,
    });
    expect(resolveTapManaProduction({ id: '1', name: 'Sanctum Weaver' }, sanctumWeaver, ctx)).toEqual({
      mode: 'choose',
      options: ['W', 'U', 'B', 'R', 'G'],
      amount: 2,
    });

    // Non-mana / sacrifice tap abilities are ignored
    expect(resolveBattlefieldMana({ name: 'Power Conduit' }, powerConduit, ctx)).toBeNull();
    expect(resolveTapManaProduction({ name: 'Power Conduit' }, powerConduit, ctx)).toBeNull();
    expect(resolveBattlefieldMana({ name: 'Treasure Token' }, treasure, ctx)).toBeNull();
    expect(resolveTapManaProduction({ name: 'Treasure Token' }, treasure, ctx)).toBeNull();
  });

  it('handles double-mana lands (Ancient Tomb) and bounce lands (Simic Growth Chamber)', () => {
    const tomb: SeatCardMeta = {
      typeLine: 'Land',
      text: '{T}: Add {C}{C}. Ancient Tomb deals 2 damage to you.',
      producedMana: ['C'],
    };
    const bounce: SeatCardMeta = {
      typeLine: 'Land',
      text: 'Simic Growth Chamber enters tapped.\n{T}: Add {G}{U}.',
      producedMana: ['G', 'U'],
    };
    const ctx = makeCtx([['Ancient Tomb', tomb], ['Simic Growth Chamber', bounce]]);

    expect(resolveBattlefieldMana({ name: 'Ancient Tomb' }, tomb, ctx)).toEqual({ colors: ['C'], amount: 2 });
    expect(resolveTapManaProduction({ name: 'Ancient Tomb' }, tomb, ctx)).toEqual({
      mode: 'choose',
      options: ['C'],
      amount: 2,
    });
    expect(resolveTapManaProduction({ name: 'Simic Growth Chamber' }, bounce, ctx)).toEqual({
      mode: 'all',
      options: ['U', 'G'],
      amount: 1,
    });
  });
});

describe('combination mana sources (filter lands)', () => {
  it('asks one pick per mana for filter lands and any-combination wording', () => {
    const filter: SeatCardMeta = { typeLine: 'Land', text: '{T}: Add {U}{U}, {U}{B}, or {B}{B}.' };
    const combination: SeatCardMeta = { typeLine: 'Land', text: '{T}: Add two mana in any combination of {U} and {B}.' };
    const ctx = makeCtx([['Any Filter', filter], ['Combo Land', combination]]);

    expect(resolveTapManaProduction({ name: 'Any Filter' }, filter, ctx)).toEqual({
      mode: 'choose',
      options: ['U', 'B'],
      amount: 2,
      combination: true,
    });
    expect(resolveTapManaProduction({ name: 'Combo Land' }, combination, ctx)).toEqual({
      mode: 'choose',
      options: ['U', 'B'],
      amount: 2,
      combination: true,
    });
  });

  it('keeps any-one-color sources as a single pick', () => {
    const lotus: SeatCardMeta = { typeLine: 'Artifact', text: '{T}: Add three mana of any one color.' };
    const weaver: SeatCardMeta = {
      typeLine: 'Enchantment Creature — Dryad',
      text: '{T}: Add X mana of any one color, where X is the number of enchantments you control.',
    };
    const saga: SeatCardMeta = { typeLine: 'Enchantment — Saga' };
    const ctx = makeCtx(
      [['Gilded Lotus', lotus], ['Sanctum Weaver', weaver], ['Test Saga', saga]],
      { ownBattlefield: [{ id: '1', name: 'Sanctum Weaver' }, { id: '2', name: 'Test Saga' }] },
    );

    expect(resolveTapManaProduction({ name: 'Gilded Lotus' }, lotus, ctx)).toEqual({
      mode: 'choose',
      options: ['W', 'U', 'B', 'R', 'G'],
      amount: 3,
    });
    expect(resolveTapManaProduction({ id: '1', name: 'Sanctum Weaver' }, weaver, ctx)).toEqual({
      mode: 'choose',
      options: ['W', 'U', 'B', 'R', 'G'],
      amount: 2,
    });
  });

  it('keeps repeated colorless and single-alternative wording as before', () => {
    const tomb: SeatCardMeta = { typeLine: 'Land', text: '{T}: Add {C}{C}.' };
    const dual: SeatCardMeta = { typeLine: 'Land', text: '{T}: Add {W} or {U}.' };
    const ctx = makeCtx([['Ancient Tomb', tomb], ['Coastal Tower', dual]]);

    expect(resolveTapManaProduction({ name: 'Ancient Tomb' }, tomb, ctx)).toEqual({
      mode: 'choose',
      options: ['C'],
      amount: 2,
    });
    expect(resolveTapManaProduction({ name: 'Coastal Tower' }, dual, ctx)).toEqual({
      mode: 'choose',
      options: ['W', 'U'],
      amount: 1,
    });
  });
});

describe('reminder text and quoted abilities are not own mana abilities', () => {
  const text = [
    'When this enters, create a Treasure token.',
    ' (It is an artifact with "{T}, Sacrifice this artifact: Add one mana of any color.")',
    '\nCreatures you control have "{T}: Add {R} or {G}."',
  ].join('');
  it('strips parenthesized and quoted text', () => {
    const out = stripReminderAndQuotedText(text);
    expect(out).not.toMatch(/Add/);
    expect(stripReminderAndQuotedText('{T}: Add {G}. (Reminder.)')).toBe('{T}: Add {G}. ');
  });
  it('does not make a permanent with such text tap for mana', () => {
    const aerid: SeatCardMeta = { typeLine: 'Legendary Creature', text };
    const ctx = makeCtx([['Aerid', aerid]]);
    expect(resolveTapManaProduction({ name: 'Aerid' }, aerid, ctx)).toBeNull();
  });
  it('still reads a real tap ability beside reminder text', () => {
    const rock: SeatCardMeta = { typeLine: 'Artifact', text: '{T}: Add {C}{C}. (Two colorless.)' };
    const ctx = makeCtx([['Rock', rock]]);
    expect(resolveTapManaProduction({ name: 'Rock' }, rock, ctx)?.options).toEqual(['C']);
  });
});

describe('hasSacrificeManaAbility', () => {
  it('finds "Sacrifice a creature: Add" with or without {T}', () => {
    const altar = { typeLine: 'Artifact', text: 'Sacrifice a creature: Add {C}{C}.' };
    expect(hasSacrificeManaAbility({ name: 'Ashnod\'s Altar' }, altar)).toBe(true);
    expect(hasSacrificeManaAbility(
      { name: 'Phyrexian Tower' },
      { typeLine: 'Land', text: '{T}: Add {C}.\n{T}, Sacrifice a creature: Add {B}{B}.' },
    )).toBe(true);
  });

  it('ignores other costs and non-mana sacrifice abilities', () => {
    expect(hasSacrificeManaAbility({ name: 'Viscera Seer' }, { typeLine: 'Creature', text: 'Sacrifice a creature: Scry 1.' })).toBe(false);
    expect(hasSacrificeManaAbility({ name: 'Forest' }, { typeLine: 'Basic Land — Forest', text: '{T}: Add {G}.' })).toBe(false);
    expect(hasSacrificeManaAbility({ name: 'X' }, { typeLine: 'Artifact', text: '{1}, Sacrifice an artifact: Add {C}.' })).toBe(false);
  });

  it('resolves land mana from activeFace when an MDFC is played as its land back face', () => {
    const pinnacleMonk: SeatCardMeta = {
      typeLine: 'Creature — Djinn Monk // Land',
      layout: 'modal_dfc',
      faces: [
        { name: 'Pinnacle Monk', typeLine: 'Creature — Djinn Monk', manaCost: '{3}{R}{R}', power: '2', toughness: '2', text: 'Prowess' },
        {
          name: 'Mystic Peak',
          typeLine: 'Land',
          text: 'As Mystic Peak enters, you may pay 3 life. If you don\'t, it enters tapped.\n{T}: Add {R}.',
        },
      ],
    };
    const ctx = makeCtx([['Pinnacle Monk', pinnacleMonk]]);
    expect(resolveBattlefieldMana({ name: 'Pinnacle Monk' }, pinnacleMonk, ctx)).toBeNull();
    expect(resolveBattlefieldMana({ name: 'Pinnacle Monk', activeFace: 'Mystic Peak' }, pinnacleMonk, ctx)).toEqual({
      colors: ['R'],
    });
    expect(resolveTapManaProduction({ name: 'Pinnacle Monk', activeFace: 'Mystic Peak' }, pinnacleMonk, ctx)).toEqual({
      mode: 'choose',
      options: ['R'],
      amount: 1,
    });
  });
});

describe('hasSelfSacrificeManaAbility (cockatrice-commander#1199)', () => {
  const artifact = (text: string) => ({ typeLine: 'Artifact', text });

  it('finds mana abilities that sacrifice the card itself, in old and new wording', () => {
    expect(hasSelfSacrificeManaAbility(
      { name: 'Treasure' },
      artifact('{T}, Sacrifice this artifact: Add one mana of any color.'),
    )).toBe(true);
    expect(hasSelfSacrificeManaAbility(
      { name: 'Treasure' },
      artifact('{T}, Sacrifice this token: Add one mana of any color.'),
    )).toBe(true);
    expect(hasSelfSacrificeManaAbility(
      { name: 'Lotus Petal' },
      artifact('{T}, Sacrifice Lotus Petal: Add one mana of any color.'),
    )).toBe(true);
    expect(hasSelfSacrificeManaAbility({ name: 'Gold' }, artifact('Sacrifice this artifact: Add one mana of any color.'))).toBe(true);
  });

  it('ignores sacrificing other permanents, non-mana abilities and cards without text', () => {
    expect(hasSelfSacrificeManaAbility({ name: 'Ashnod\'s Altar' }, artifact('Sacrifice a creature: Add {C}{C}.'))).toBe(false);
    expect(hasSelfSacrificeManaAbility({ name: 'Food' }, artifact('{2}, {T}, Sacrifice this artifact: You gain 3 life.'))).toBe(false);
    expect(hasSelfSacrificeManaAbility({ name: 'Clue' }, artifact('{2}, Sacrifice this artifact: Draw a card.'))).toBe(false);
    expect(hasSelfSacrificeManaAbility({ name: 'Treasure' }, undefined)).toBe(false);
  });
});

describe('mana sources are read from rules text, not from the card name', () => {
  const land = (text: string): SeatCardMeta => ({ typeLine: 'Land', text });
  const board: [string, SeatCardMeta][] = [
    ['Own Legend', { typeLine: 'Legendary Enchantment Creature', colors: ['G', 'W'], manaCost: '{G}{W}' }],
    ['Their Swamp', { typeLine: 'Basic Land — Swamp' }],
  ];
  const colorsOf = (meta: SeatCardMeta) => resolveBattlefieldMana({ id: '1', name: 'Any Card' }, meta, makeCtx(
    [...board, ['Any Card', meta]],
    { ownBattlefield: [{ id: '2', name: 'Own Legend' }], opponentBattlefield: [{ name: 'Their Swamp' }], commanderColorIdentity: ['R'] },
  ))?.colors;

  it.each<[string, SeatCardMeta, string[]]>([
    ['commander identity', land('{T}: Add one mana of any color in your commander\'s color identity.'), ['R']],
    ['an opponent\'s lands', land('{T}: Add one mana of any color that a land an opponent controls could produce.'), ['B']],
    ['a permanent\'s color', land('{T}: Choose a color of a permanent you control. Add one mana of that color.'), ['W', 'G']],
    ['each color you control', {
      typeLine: 'Creature', text: '{T}: For each color among permanents you control, add one mana of that color.',
    }, ['W', 'G']],
    ['any color, some of it restricted', land(
      '{T}: Add {C}.\n{T}: Add one mana of any color. Spend this mana only to cast a legendary spell.\n'
      + '{T}: Add one mana of any color among legendary permanents you control.',
    ), ['W', 'U', 'B', 'R', 'G']],
  ])('reads %s', (_label, meta, colors) => {
    expect(colorsOf(meta)).toEqual(colors);
  });

  it('reads the life a land costs to tap', () => {
    expect(resolveLandTapSideEffect('Any Land', land('{T}: Add {C}.\n{T}: Add {W} or {U}. This land deals 1 damage to you.')))
      .toEqual({ lifeLossOn: 'colored', lifeLossAmount: 1 });
    expect(resolveLandTapSideEffect('Any Land', land('{T}, Pay 1 life: Add one mana of any color.')))
      .toEqual({ lifeLossOn: 'colored', lifeLossAmount: 1 });
    expect(resolveLandTapSideEffect('Any Land', land('Whenever this land becomes tapped, it deals 1 damage to you.')))
      .toEqual({ lifeLossOn: 'any', lifeLossAmount: 1 });
  });

  it('announces what else tapping the permanent for mana does, in its own words', () => {
    const note = (name: string, text: string) => resolveLandTapSideEffect(name, land(text))?.chatNote;
    expect(note('Any Grove', '{T}: Add {G}.\nWhenever you tap Any Grove for mana, each opponent gains 1 life.'))
      .toBe('Any Grove: Each opponent gains 1 life.');
    expect(note('Any Grove', 'Whenever you tap this land for mana, target opponent draws a card.'))
      .toBe('Any Grove: Target opponent draws a card.');
    expect(note('Anya, the Tester', 'Whenever you tap Anya for mana, scry 1.')).toBe('Anya, the Tester: Scry 1.');
    // Another permanent's trigger, and extra mana, are not this card's reminder.
    expect(note('Any Grove', 'Whenever you tap a creature for mana, draw a card.')).toBeUndefined();
    expect(note('Any Grove', 'Whenever you tap this land for mana, add an additional {G}.')).toBeUndefined();
  });

  it('knows nothing from the name alone', () => {
    expect(resolveLandMana({ name: 'Command Tower' }, { typeLine: 'Land' }, makeCtx([]))).toBeNull();
    expect(resolveLandTapSideEffect('City of Brass', { typeLine: 'Land' })).toBeNull();
  });
});

describe('lands changed by other permanents', () => {
  const forest: SeatCardMeta = { typeLine: 'Basic Land — Forest' };
  const aura = (text: string): SeatCardMeta => ({ typeLine: 'Enchantment — Aura', text: `Enchant land\n${text}` });
  const tap = (meta: SeatCardMeta) => resolveTapManaEntries({ id: '1', name: 'Forest' }, forest, makeCtx(
    [['Forest', forest], ['Any Aura', meta]],
    { ownPlayerId: 1, ownBattlefield: [{ id: '1', name: 'Forest' }, { id: '2', name: 'Any Aura', attachTargetCardId: 1 }] },
  )).map((e) => ({ ...e.production, isBonus: e.isBonus ?? false }));
  const any = ['W', 'U', 'B', 'R', 'G'];
  const green = { mode: 'choose', options: ['G'], amount: 1, isBonus: false };

  it('adds an Aura\'s bonus mana beside the land\'s own', () => {
    const bonus = (what: string) => aura(`Whenever enchanted land is tapped for mana, its controller adds an additional ${what}.`);
    expect(tap(bonus('{G}{G}'))).toEqual([green, { mode: 'choose', options: ['G'], amount: 2, isBonus: true }]);
    expect(tap(bonus('one mana of any color'))).toEqual([green, { mode: 'choose', options: any, amount: 1, isBonus: true }]);
    // Any combination: each mana is its own pick.
    expect(tap(bonus('two mana in any combination of colors'))).toEqual([
      green,
      { mode: 'choose', options: any, amount: 1, isBonus: true },
      { mode: 'choose', options: any, amount: 1, isBonus: true },
    ]);
    // An amount the client can't count is left to the player.
    expect(tap(bonus('{G} for each Elf on the battlefield'))).toEqual([green]);
  });

  it('uses the ability an Aura gives the land instead of adding to it', () => {
    expect(tap(aura('Enchanted land has "{T}: Add two mana of any one color."')))
      .toEqual([{ mode: 'choose', options: any, amount: 2, isBonus: false }]);
    expect(tap(aura('Enchanted land has “{T}: Add one mana of any color.”')))
      .toEqual([{ mode: 'choose', options: any, amount: 1, isBonus: false }]);
  });

  it('ignores creature-land and other Auras', () => {
    expect(tap(aura('Enchanted land is a 4/4 Elemental creature with reach and haste. It\'s still a land.'))).toEqual([green]);
  });

  it.each<[string, string, string[]]>([
    ['Blazemire Verge', '{T}: Add {B}.\n{T}: Add {R}. Activate only if you control a Swamp or a Mountain.', ['B']],
    ['Crumbling Vestige', 'When Crumbling Vestige enters, add one mana of any color.\n{T}: Add {C}.', ['C']],
    [
      'Forgotten Monument',
      '{T}: Add {C}.\nOther Caves you control have "{T}, Pay 1 life: Add one mana of any color."',
      ['C'],
    ],
    [
      'The World Tree',
      '{T}: Add {G}.\nAs long as you control six or more lands, lands you control have "{T}: Add one mana of any color."',
      ['G'],
    ],
  ])('offers only what tapping %s can add', (_name, text, options) => {
    const land: SeatCardMeta = { typeLine: 'Land', text };
    expect(resolveTapManaEntries({ id: '1', name: 'Any Land' }, land, makeCtx([['Any Land', land]]))
      .map((e) => e.production.options)).toEqual([options]);
  });

  it.each([
    ['As long as you control six or more lands, lands you control have "{T}: Add one mana of any color."', 6, any],
    ['As long as you control six or more lands, lands you control have "{T}: Add one mana of any color."', 5, ['G']],
    ['Each land and Ally you control has "{T}: Add one mana of any color."', 1, any],
  ])('reads "%s" with %i lands', (text, count, options) => {
    const lands = Array.from({ length: count }, (_, i) => ({ id: String(i + 1), name: 'Forest' }));
    const ctx = makeCtx([['Forest', forest], ['Any Grant', { typeLine: 'Creature', text }]], {
      ownBattlefield: [...lands, { id: '9', name: 'Any Grant' }],
    });
    expect(resolveTapManaEntries(lands[0], forest, ctx).map((e) => e.production.options)).toEqual([options]);
    expect(mayHaveGrantedMana(lands[0], forest, ctx)).toBe(options === any);
  });

  it.each<[string, string, string[]]>([
    ['Song of the Dryads', 'Enchanted permanent is a colorless Forest land.', ['B', 'G']],
    [
      'Imprisoned in the Moon',
      'Enchanted permanent is a colorless land with "{T}: Add {C}" and loses all other card types and abilities.',
      ['C'],
    ],
  ])('reads the land %s makes of a permanent, with Urborg out', (_name, text, options) => {
    const coffers: SeatCardMeta = { typeLine: 'Land', text: '{2}, {T}: Add {B} for each Swamp you control.' };
    const urborg: SeatCardMeta = { typeLine: 'Legendary Land', text: 'Each land is a Swamp in addition to its other land types.' };
    const card = { id: '1', name: 'Any Coffers' };
    const ctx = makeCtx([['Any Coffers', coffers], ['Any Urborg', urborg], ['Any Aura', aura(text)]], {
      ownPlayerId: 1,
      ownBattlefield: [card, { id: '2', name: 'Any Urborg' }, { id: '3', name: 'Any Aura', attachTargetCardId: 1 }],
    });
    expect(resolveTapManaEntries(card, coffers, ctx).map((e) => e.production.options)).toEqual([options]);
    expect(metaWithoutPaidMana(card, coffers, ctx)).toBeNull();
  });

  it('reads who a static applies to', () => {
    const colorsWith = (text: string, side: 'own' | 'opponent') => resolveLandMana({ name: 'Forest' }, forest, makeCtx(
      [['Forest', forest], ['Any Static', { typeLine: 'Enchantment', text }]],
      side === 'own' ? { ownBattlefield: [{ name: 'Any Static' }] } : { opponentBattlefield: [{ name: 'Any Static' }] },
    ))?.colors;
    const allTypes = 'Lands you control are every basic land type in addition to their other types.';
    expect(colorsWith(allTypes, 'own')).toEqual(any);
    expect(colorsWith(allTypes, 'opponent')).toEqual(['G']);
    expect(colorsWith('All lands are Islands in addition to their other types.', 'opponent')).toEqual(['U', 'G']);
    expect(colorsWith('Nonbasic lands are Islands.', 'opponent')).toEqual(['G']);
  });

  it('turns a nonbasic land\'s own static off when nonbasic lands are set to Mountains', () => {
    const ctx = makeCtx([
      ['Forest', forest],
      ['Any Moon', { typeLine: 'Enchantment', text: 'Nonbasic lands are Mountains.' }],
      ['Any Urborg', { typeLine: 'Legendary Land', text: 'Each land is a Swamp in addition to its other land types.' }],
    ], { opponentBattlefield: [{ name: 'Any Urborg' }, { name: 'Any Moon' }] });
    expect(resolveLandMana({ name: 'Forest' }, forest, ctx)).toEqual({ colors: ['G'] });
  });
});

describe('variable-counter mana (storage lands)', () => {
  const storageText = '{T}: Put a storage counter on Any Storage.\n'
    + '{T}, Remove X storage counters from Any Storage: Add X mana in any combination of {B} and/or {G}.';
  const storageMeta: SeatCardMeta = { typeLine: 'Land', text: storageText };
  const storage = (value: number, counterType = 'storage') => ({
    name: 'Any Storage',
    counters: [{ id: 100, value, counterType }],
  });

  it('detects the ability from the cost and counter text, never the card name', () => {
    expect(resolveCounterManaAbility(storage(3), storageMeta)).toEqual({
      options: ['B', 'G'],
      combination: true,
      maxX: 3,
      counterId: 100,
      counterType: 'storage',
      counters: [{ id: 100, value: 3 }],
    });
  });

  it('reads any-one-color X mana and a lone unnamed counter', () => {
    const meta: SeatCardMeta = { typeLine: 'Land', text: '{T}, Remove X counters from CARDNAME: Add X mana of any one color.' };
    expect(resolveCounterManaAbility({ name: 'Any Card', counters: [{ id: 7, value: 2 }] }, meta)).toEqual({
      options: ['W', 'U', 'B', 'R', 'G'],
      combination: false,
      maxX: 2,
      counterId: 7,
      counters: [{ id: 7, value: 2 }],
    });
  });

  it('allows no X when the named counter is not on the permanent', () => {
    expect(resolveCounterManaAbility(storage(2, 'charge'), storageMeta)?.maxX).toBe(0);
    expect(resolveCounterManaAbility({ name: 'Any Storage' }, storageMeta)?.maxX).toBe(0);
  });

  it('ignores fixed removals and other costs beside the removal', () => {
    expect(resolveCounterManaAbility(storage(2), {
      typeLine: 'Land',
      text: '{T}, Remove a storage counter from Any Card: Add {C}.',
    })).toBeNull();
    expect(resolveCounterManaAbility(storage(2), {
      typeLine: 'Land',
      text: '{1}, Remove X storage counters from Any Card: Add X mana of any one color.',
    })).toBeNull();
    expect(resolveCounterManaAbility(storage(2), {
      typeLine: 'Land',
      text: '{T}, Remove X storage counters from Another Card: Add X mana of any one color.',
    })).toBeNull();
  });

  it('rides beside the land\'s tap entry and keeps the highest X', () => {
    const ctx = makeCtx([['Any Storage', storageMeta]]);
    expect(resolveTapManaEntries({ name: 'Any Storage', counters: [{ id: 100, value: 2, counterType: 'storage' }] }, storageMeta, ctx))
      .toEqual([{
        sourceName: 'Any Storage',
        production: { mode: 'all', options: ['B', 'G'], amount: 2 },
        counterMana: {
          maxX: 2, counterId: 100, counterType: 'storage', combination: true, counters: [{ id: 100, value: 2 }],
        },
      }]);
    // The X line is not free production: no counter, no mana.
    expect(resolveTapManaEntries({ name: 'Any Storage' }, storageMeta, ctx)).toEqual([]);
  });
});

describe('hasPaidTapManaAbility (autotrice#4161)', () => {
  const card = (text: string, typeLine = 'Artifact'): SeatCardMeta => ({ typeLine, text });

  it.each([
    ['Rakdos Signet', card('{1}, {T}: Add {B}{R}.')],
    ['Cabal Coffers', card('{2}, {T}: Add {B} for each Swamp you control.', 'Land')],
    ['Mystic Gate', card('{T}: Add {C}.\n{W/U}, {T}: Add {W}{W}, {W}{U}, or {U}{U}.', 'Land')],
  ])('reads the mana cost of %s', (name, meta) => {
    expect(hasPaidTapManaAbility({ name }, meta)).toBe(true);
  });

  it.each([
    ['Sol Ring', card('{T}: Add {C}{C}.')],
    ['Mind Stone', card('{T}: Add {C}.\n{1}, {T}, Sacrifice this artifact: Draw a card.')],
    ['Golden Egg', card('{1}, {T}, Sacrifice this artifact: Add one mana of any color.')],
    ['An X cost', card('{X}, {T}: Add X mana of any one color.')],
    ['An energy cost', card('{E}, {T}: Add one mana of any color.')],
    ['A granted ability', card('Lands you control have "{1}, {T}: Add {B}{R}."')],
  ])('leaves out %s', (name, meta) => {
    expect(hasPaidTapManaAbility({ name }, meta)).toBe(false);
  });

  it('leaves out a card with no data', () => {
    expect(hasPaidTapManaAbility({ name: 'Rakdos Signet' }, undefined)).toBe(false);
  });
});

describe('abilities that cost mana, apart from the free ones (#872)', () => {
  const card = (text: string, typeLine = 'Land'): SeatCardMeta => ({ typeLine, text });
  const ruins = card('{T}: Add {C}.\n{U/B}, {T}: Add {U}{U}, {U}{B}, or {B}{B}.');
  const freeColors = (name: string, meta: SeatCardMeta, ctx = makeCtx([[name, meta]])) => {
    const rest = metaWithoutPaidMana({ id: '1', name }, meta, ctx);
    return rest && resolveTapManaEntries({ id: '1', name }, rest, ctx).flatMap((entry) => entry.production.options);
  };

  it.each<[string, SeatCardMeta, string[]]>([
    ['Sunken Ruins', { ...ruins, producedMana: ['B', 'C', 'U'] }, ['C']],
    ['Shimmering Grotto', card('{T}: Add {C}.\n{1}, {T}: Add one mana of any color.'), ['C']],
    ['Cascading Cataracts', card('Indestructible\n{T}: Add {C}.\n{5}, {T}: Add five mana in any combination of colors.'), ['C']],
    ['Phyrexian Cost', card('{T}: Add {R}.\n{G/P}, {T}: Add {G}{G}.'), ['R']],
    ['Paid Rock', card('{T}: Add {C}.\n{1}, {T}: Add one mana of any color.', 'Artifact'), ['C']],
    ['Heap Gate', card(
      '{T}: Add {C}.\n{1}, {T}: Add one mana of any color.\n{1}, {T}, Tap an untapped Gate you control: Create a Treasure token. '
      + '(It\'s an artifact with "{T}, Sacrifice this token: Add one mana of any color.")',
    ), ['C']],
    ['Two Paid', card('{1}, {T}: Add {C}{C}.\n{2}, {T}: Add {R}{R}{R}.', 'Artifact'), []],
  ])('leaves %s the mana it makes without paying', (name, meta, colors) => {
    expect(freeColors(name, meta)).toEqual(colors);
  });

  it.each([
    ['Hallowed Fountain', card('({T}: Add {W} or {U}.)', 'Land — Plains Island')],
    ['Caves of Koilos', card('{T}: Add {C}.\n{T}: Add {W} or {B}. This land deals 1 damage to you.')],
    ['Rakdos Signet', card('{1}, {T}: Add {B}{R}.', 'Artifact')],
    ['Cabal Coffers', card('{2}, {T}: Add {B} for each Swamp you control.')],
  ])('has nothing to set apart on %s', (name, meta) => {
    expect(freeColors(name, meta)).toBeNull();
  });

  it('sets the one paid ability apart once another permanent gives the land a free one', () => {
    const coffers = card('{2}, {T}: Add {B} for each Swamp you control.');
    const urborg = card('Each land is a Swamp in addition to its other land types.', 'Legendary Land');
    const entries: [string, SeatCardMeta][] = [['Cabal Coffers', coffers], ['Urborg, Tomb of Yawgmoth', urborg]];
    const ctx = makeCtx(entries, { ownBattlefield: [{ id: '1', name: 'Cabal Coffers' }, { id: '2', name: 'Urborg, Tomb of Yawgmoth' }] });
    expect(freeColors('Cabal Coffers', coffers, ctx)).toEqual(['B']);
  });

  it('names the ability that makes a color for free, and knows where the paid abilities stand', () => {
    const coffers = card('{2}, {T}: Add {B} for each Swamp you control.');
    const urborg = card('Each land is a Swamp in addition to its other land types.', 'Legendary Land');
    const growth = card('Enchant land\nEnchanted land is a Forest in addition to its other types.', 'Enchantment — Aura');
    const ctx = makeCtx([['Cabal Coffers', coffers], ['Urborg, Tomb of Yawgmoth', urborg], ['Any Aura', growth]], {
      ownBattlefield: [{ id: '1', name: 'Cabal Coffers' }, { id: '3', name: 'Any Aura', attachTargetCardId: 1 }],
      opponentBattlefield: [{ name: 'Urborg, Tomb of Yawgmoth' }],
    });
    const land = { id: '1', name: 'Cabal Coffers' };
    expect((['W', 'U', 'B', 'R', 'G', 'C'] as const).map((color) => freeManaAbilityFor(land, coffers, color, ctx)?.abilityKey))
      .toEqual([undefined, undefined, 'basic:Swamp', undefined, 'basic:Forest', undefined]);
    // One of the card's own is named by its place, whatever its condition: the server checks that.
    const pyramid = card(
      '{2}, {T}: Add one mana of any color. Put a brick counter on this.\n'
      + '{T}: Add three mana of any one color. Activate only if there are three or more brick counters on this.',
      'Artifact',
    );
    expect(freeManaAbilityFor({ id: '9', name: 'Any Pyramid' }, pyramid, 'W', ctx)).toEqual({ abilityIndex: 1, conditional: true });
    const two = card('{T}: Add {G}.\n{T}: Add {G} or {R}.\n{1}, {T}: Add {R}{R}.', 'Artifact');
    expect(freeManaAbilityFor({ id: '9', name: 'Two Free' }, two, 'R', ctx)).toEqual({ abilityIndex: 1 });
    expect(freeManaAbilityFor({ id: '9', name: 'Two Free' }, two, 'G', ctx)).toBeNull();
    // A granted one has a key only the server knows.
    const lantern = card('Lands you control have "{T}: Add one mana of any color."', 'Artifact');
    const granted = makeCtx([['Sunken Ruins', ruins], ['Any Lantern', lantern]], {
      ownBattlefield: [{ id: '1', name: 'Sunken Ruins' }, { id: '2', name: 'Any Lantern' }],
    });
    expect(freeManaAbilityFor({ id: '1', name: 'Sunken Ruins' }, ruins, 'B', granted)).toBeNull();
    expect(freeManaAbilityFor({ id: '1', name: 'Sunken Ruins' }, ruins, 'C', granted)).toEqual({ abilityIndex: 0 });
    const beacon = card('{T}: Add {C}.\n{1}, {T}: Add two mana of different colors.');
    expect([1, 2, 3].map((amount) => manaMustDiffer({ name: 'Any Beacon' }, beacon, amount))).toEqual([false, true, false]);
    expect([...paidManaPositions(land, coffers)]).toEqual([0]);
    expect([...paidManaPositions({ name: 'Sunken Ruins' }, ruins)]).toEqual([1]);
    expect([...paidManaPositions({ name: 'Any Land' }, card('{1}, {T}: Draw a card.\n{T}: Add {C}.'))]).toEqual([]);
  });

  it.each<[string, string, string, boolean, 'own'?]>([
    ['Alpine Moon on a land', 'Land', 'Lands your opponents control with the chosen name lose all land types and abilities, and they gain '
      + '"{T}: Add one mana of any color."', true],
    ['Cryptolith Rite on a creature', 'Creature — Satyr', 'Creatures you control have “{T}: Add one mana of any color.”', true, 'own'],
    ['an opponent\'s Cryptolith Rite', 'Creature — Satyr', 'Creatures you control have "{T}: Add one mana of any color."', false],
    ['Cryptolith Rite on a land', 'Land', 'Creatures you control have "{T}: Add one mana of any color."', false, 'own'],
    ['an Aura on another card', 'Land', 'Enchanted land has "{T}: Add {W} or {B}."', false],
    ['a token maker', 'Land', 'Create a Treasure token. (It has "{T}, Sacrifice this token: Add one mana of any color.")', false],
    ['Urborg', 'Land', 'Each land is a Swamp in addition to its other land types.', false],
  ])('tells whether another permanent may grant mana: %s', (_name, typeLine, text, granted, side) => {
    const other = { id: '2', name: 'Other', attachTargetCardId: 5 };
    const ctx = makeCtx([['Any Card', card('{T}: Add {C}.', typeLine)], ['Other', card(text, 'Enchantment')]], {
      ownBattlefield: [{ id: '1', name: 'Any Card' }, ...(side ? [other] : [])],
      opponentBattlefield: side ? [] : [other],
    });
    expect(mayHaveGrantedMana({ id: '1', name: 'Any Card' }, card('{T}: Add {C}.', typeLine), ctx)).toBe(granted);
  });

  it.each([
    ['Until end of turn, lands you control gain "{T}: Add one mana of any color."', true],
    ['{T}: Add {C}.\nAs long as Riftstone Portal is in your graveyard, lands you control have "{T}: Add {G} or {W}."', true],
    ['{2}, Exile Shattered Seraph from your hand: Target land gains "{T}: Add {W}, {U}, or {B}."', true],
    ['Lands you control have "{T}: Add one mana of any color."', false],
    ['Destroy target land.', false],
  ])('finds what may still give lands mana from the graveyard: %s', (text, found) => {
    const spent = [{ id: '1', name: 'Any Spell' }];
    expect(manaGrantsOffBattlefield(spent, new Map([['Any Spell', card(text, 'Instant')]]))).toEqual(found ? spent : []);
  });

  it('has nothing to set apart on a land that lost its abilities', () => {
    const moon = card('Nonbasic lands are Mountains.', 'Enchantment');
    const ctx = makeCtx([['Sunken Ruins', ruins], ['Blood Moon', moon]], { opponentBattlefield: [{ name: 'Blood Moon' }] });
    expect(freeColors('Sunken Ruins', ruins, ctx)).toBeNull();
  });

  it('knows which mana may be split by the ability that makes it', () => {
    const cataracts = card('{T}: Add {C}.\n{5}, {T}: Add five mana in any combination of colors.');
    const lotus = card('{T}: Add three mana of any one color.', 'Artifact');
    expect(manaMaySplit({ name: 'Sunken Ruins' }, ruins, ['U', 'B'], 2)).toBe(true);
    expect(manaMaySplit({ name: 'Sunken Ruins' }, ruins, ['U', 'B', 'C'], 1)).toBe(false);
    expect(manaMaySplit({ name: 'Cascading Cataracts' }, cataracts, ['W', 'U', 'B', 'R', 'G'], 5)).toBe(true);
    expect(manaMaySplit({ name: 'Gilded Lotus' }, lotus, ['W', 'U', 'B', 'R', 'G'], 3)).toBe(false);
  });
});

describe('mana restrictions', () => {
  const land = (text: string): SeatCardMeta => ({ typeLine: 'Land', text });

  it('reads the spend-only clause from rules text', () => {
    expect(resolveManaRestrictionNote(
      { name: 'Any Card' },
      land('{T}: Add one mana of any color. Spend this mana only to cast creature spells.'),
    )).toBe('Spend this mana only to cast creature spells.');
    expect(resolveManaRestrictionNote(
      { name: 'Any Card' },
      land('{T}: Add {R}. This mana can\'t be spent to cast noncreature spells.'),
    )).toBe('This mana can\'t be spent to cast noncreature spells.');
  });

  it('ignores normal production and flexibility notes', () => {
    expect(resolveManaRestrictionNote({ name: 'Any Card' }, land('{T}: Add {G}.'))).toBeNull();
    expect(resolveManaRestrictionNote(
      { name: 'Any Card' },
      land('{T}: Add {C}. You may spend mana as though it were mana of any color.'),
    )).toBeNull();
    expect(resolveManaRestrictionNote({ name: 'Any Card' }, undefined)).toBeNull();
  });
});

describe('prepareLandManaBoard & resolveBattlefieldManaMap (#850)', () => {
  const META: [string, SeatCardMeta][] = [
    ['Forest', { typeLine: 'Basic Land — Forest' }],
    ['Island', { typeLine: 'Basic Land — Island' }],
    ['Hallowed Fountain', { typeLine: 'Land — Plains Island' }],
    ['Reflecting Pool', { typeLine: 'Land', text: '{T}: Add one mana of any type that a land you control could produce.' }],
    ['Exotic Orchard', { typeLine: 'Land', text: '{T}: Add one mana of any color that a land an opponent controls could produce.' }],
    ['Blood Moon', { typeLine: 'Enchantment', text: 'Nonbasic lands are Mountains.' }],
    ['Urborg, Tomb of Yawgmoth', { typeLine: 'Legendary Land', text: 'Each land is a Swamp in addition to its other land types.' }],
    ['Utopia Sprawl', {
      typeLine: 'Enchantment — Aura',
      text: 'Enchant Forest\nWhenever enchanted Forest is tapped for mana, its controller adds an additional one mana of the chosen color.',
    }],
    ['Spreading Seas', { typeLine: 'Enchantment — Aura', text: 'Enchant land\nEnchanted land is an Island.' }],
    ['Sol Ring', { typeLine: 'Artifact', text: '{T}: Add {C}{C}.' }],
    ['Fellwar Stone', { typeLine: 'Artifact', text: '{T}: Add one mana of any color that a land an opponent controls could produce.' }],
    ['Grizzly Bears', { typeLine: 'Creature — Bear', manaCost: '{1}{G}', colors: ['G'] }],
  ];

  it('runs detectLandModifiers once on a 200-permanent board and matches per-card resolveBattlefieldMana', () => {
    const ownBattlefield: LandBoardCard[] = [
      { id: '1', ownerPlayerId: 1, name: 'Forest' },
      { id: '2', ownerPlayerId: 1, name: 'Hallowed Fountain' },
      { id: '3', ownerPlayerId: 1, name: 'Reflecting Pool' },
      { id: '4', ownerPlayerId: 1, name: 'Urborg, Tomb of Yawgmoth' },
      { id: '5', ownerPlayerId: 1, name: 'Utopia Sprawl', annotation: 'Blue', attachTargetCardId: 1, attachTargetPlayerId: 1 },
      { id: '6', ownerPlayerId: 1, name: 'Spreading Seas', attachTargetCardId: 2, attachTargetPlayerId: 1 },
      { id: '7', ownerPlayerId: 1, name: 'Sol Ring' },
    ];
    for (let i = 8; i <= 200; i++) {
      ownBattlefield.push({
        id: String(i),
        ownerPlayerId: 1,
        name: i % 2 === 0 ? 'Forest' : 'Grizzly Bears',
      });
    }
    const ctx = makeCtx(META, { ownBattlefield, ownPlayerId: 1 });

    const spy = vi.spyOn(landStatics, 'landStaticsOf');
    const resolved = resolveBattlefieldManaMap(ownBattlefield, ctx, (c) => c.id!);
    const mapCalls = spy.mock.calls.length;
    spy.mockRestore();

    // detectLandModifiers scans the 200 permanents once, plus attached-aura statics for the 2 enchanted lands
    // (once on the land itself and once when Reflecting Pool inspects those 2 enchanted lands).
    expect(mapCalls).toBeLessThanOrEqual(210);

    // Every single permanent matches standalone per-card resolveBattlefieldMana.
    for (const card of ownBattlefield) {
      expect(resolved.get(card.id!)).toEqual(
        resolveBattlefieldMana(card, ctx.cardMetaByName.get(card.name), ctx),
      );
    }
    expect(resolved.get('1')).toEqual({ colors: ['U', 'B', 'G'] });
    expect(resolved.get('2')).toEqual({ colors: ['U', 'B'], dynamic: true });
    expect(resolved.get('3')).toEqual({ colors: ['U', 'B', 'G'], dynamic: true });
    expect(resolved.get('7')).toEqual({ colors: ['C'], amount: 2 });
    expect(resolved.get('9')).toBeNull();
  });

  it('matches per-card resolveBattlefieldMana with Blood Moon, Exotic Orchard, and Fellwar Stone while caching opponent colors', () => {
    const ownBattlefield: LandBoardCard[] = [
      { id: '1', ownerPlayerId: 1, name: 'Forest' },
      { id: '2', ownerPlayerId: 1, name: 'Hallowed Fountain' },
      { id: '3', ownerPlayerId: 1, name: 'Reflecting Pool' },
      { id: '4', ownerPlayerId: 1, name: 'Exotic Orchard' },
      { id: '5', ownerPlayerId: 1, name: 'Blood Moon' },
      { id: '6', ownerPlayerId: 1, name: 'Urborg, Tomb of Yawgmoth' },
      { id: '7', ownerPlayerId: 1, name: 'Fellwar Stone' },
      { id: '8', ownerPlayerId: 1, name: 'Utopia Sprawl', annotation: 'White', attachTargetCardId: 1, attachTargetPlayerId: 1 },
    ];
    const opponentBattlefield: LandBoardCard[] = [
      { id: '101', ownerPlayerId: 2, name: 'Island' },
      { id: '102', ownerPlayerId: 2, name: 'Hallowed Fountain' },
      { id: '103', ownerPlayerId: 2, name: 'Exotic Orchard' },
    ];
    const ctx = makeCtx(META, { ownBattlefield, opponentBattlefield, ownPlayerId: 1 });

    const spy = vi.spyOn(landStatics, 'landStaticsOf');
    const prepared = prepareLandManaBoard(ctx);
    const resolved = resolveBattlefieldManaMap(ownBattlefield, ctx, (c) => c.id!);
    const calls = spy.mock.calls.length;
    spy.mockRestore();

    // Prepared board + map each run detectLandModifiers once for own board and once for opponent board
    // (Exotic Orchard + Fellwar Stone share cached opponent colors).
    expect(calls).toBeLessThan(60);

    for (const card of ownBattlefield) {
      const expected = resolveBattlefieldMana(card, ctx.cardMetaByName.get(card.name), ctx);
      expect(resolved.get(card.id!)).toEqual(expected);
      expect(resolveBattlefieldMana(card, ctx.cardMetaByName.get(card.name), ctx, prepared)).toEqual(expected);
    }
    // Under Blood Moon, nonbasic lands become Mountains (R), suppressing Urborg and Exotic Orchard's ability,
    // while Fellwar Stone still reads opponent's Island (U) and Blood-Moon'd Hallowed Fountain (R).
    expect(resolved.get('2')).toEqual({ colors: ['R'], dynamic: true });
    expect(resolved.get('4')).toEqual({ colors: ['R'], dynamic: true });
    expect(resolved.get('7')).toEqual({ colors: ['U', 'R'], dynamic: true });
  });

  it('compares LandManaIndicator values structurally', () => {
    expect(landManaIndicatorsEqual(null, null)).toBe(true);
    expect(landManaIndicatorsEqual({ colors: ['W', 'U'] }, { colors: ['W', 'U'] })).toBe(true);
    expect(landManaIndicatorsEqual({ colors: ['W', 'U'], dynamic: true }, { colors: ['W', 'U'] })).toBe(false);
    expect(landManaIndicatorsEqual({ colors: ['C'], amount: 2 }, { colors: ['C'], amount: 3 })).toBe(false);
    expect(landManaIndicatorsEqual({ colors: ['W'] }, null)).toBe(false);
  });
});
