import { ZoneName, type CardSupportToken } from '@cockatrice/sockatrice';
import type { LookupResult, RelatedCardRef } from '@app/services';
import { catalogT } from '../../../__test-utils__/catalogT';
import menuText from '../menus.i18n.json';

import type { ContextMenuItem as CardMenuItem } from '../ContextMenu/ContextMenu';
import {
  buildRelatedActionItems,
  buildRelatedTokenItems,
  buildRelatedViewItems,
  buildTransformItems,
  createAllRelated,
  relationCount,
  type RelatedCardSource,
} from './relatedCardActions';

const t = catalogT(menuText);

const lookup = (name: string, overrides: Partial<LookupResult> = {}): LookupResult => ({
  found: true,
  source: 'dexie',
  name,
  printings: [],
  ...overrides,
});
const ref = (name: string, overrides: Partial<RelatedCardRef> = {}): RelatedCardRef => ({ name, origin: 'related', ...overrides });
const row = (item: CardMenuItem) => {
  if ('divider' in item) {
    throw new Error('unexpected divider');
  }
  return item;
};

describe('buildRelatedTokenItems', () => {
  const tokenMeta = new Map([
    ['Soldier', lookup('Soldier', {
      power: '1', toughness: '1', colors: ['W'], pinnedPrintingId: 'sol-1', printings: [{ scryfallId: 'sol-1' } as never],
    })],
    ['Treasure', lookup('Treasure', { colors: [] })],
    ['Spirit', lookup('Spirit', { power: '1', toughness: '1', colors: ['W', 'B'] })],
  ]);

  it('labels counts and P/T like desktop addRelatedCardActions', () => {
    const items = buildRelatedTokenItems(
      t,
      [
        ref('Soldier'),
        ref('Soldier', { count: '1' }),
        ref('Soldier', { count: '3' }),
        ref('Treasure', { count: 'x' }),
        ref('Unknown Token'),
      ],
      tokenMeta,
      vi.fn(),
    );
    expect(items.map((i) => row(i).label)).toEqual([
      'Token: 1/1 Soldier',
      'Token: 1/1 Soldier',
      'Token: 3x 1/1 Soldier',
      'Token: X Treasure',
      'Token: Unknown Token',
    ]);
  });

  it('creates N tokens for a numeric count and one for X, with color and printing', () => {
    const create = vi.fn();
    const [three, x, multi, persistent] = buildRelatedTokenItems(
      t,
      [ref('Soldier', { count: '3' }), ref('Treasure', { count: 'x' }), ref('Spirit'), ref('Soldier', { persistent: 'persistent' })],
      tokenMeta,
      create,
    ).map(row);

    three.onClick!();
    expect(create).toHaveBeenCalledTimes(3);
    expect(create).toHaveBeenLastCalledWith({
      name: 'Soldier',
      color: 'w',
      pt: '1/1',
      annotation: '',
      destroyOnZoneChange: true,
      faceDown: false,
      providerId: 'sol-1',
    });

    create.mockClear();
    x.onClick!();
    multi.onClick!();
    persistent.onClick!();
    expect(create.mock.calls.map(([r]) => [r.name, r.color, r.pt, r.destroyOnZoneChange])).toEqual([
      ['Treasure', '', '', true],
      ['Spirit', 'm', '1/1', true],
      ['Soldier', 'w', '1/1', false],
    ]);
  });

  it('uses the exact pin for related tokens and sends no default printing without a pin', () => {
    const create = vi.fn();
    const meta = new Map([
      ['Pinned', lookup('Pinned', { pinnedPrintingId: 'stale-pin', printings: [{ scryfallId: 'known' }] })],
      ['Unpinned', lookup('Unpinned', { printings: [{ scryfallId: 'known' }] })],
    ]);
    const [pinned, unpinned] = buildRelatedTokenItems(t, [ref('Pinned'), ref('Unpinned')], meta, create).map(row);

    pinned.onClick!();
    unpinned.onClick!();
    expect(create.mock.calls.map(([request]) => request.providerId)).toEqual(['stale-pin', '']);
  });

  it('distinguishes same-named tokens by scryfallId and sends the exact token printing', () => {
    const create = vi.fn();
    const meta = new Map([
      ['beast-66', lookup('Beast', { power: '6', toughness: '6', colors: ['G'], printings: [{ scryfallId: 'beast-66' }] })],
      ['beast-63', lookup('Beast', { power: '6', toughness: '3', colors: ['G'], printings: [{ scryfallId: 'beast-63' }] })],
      ['Beast', lookup('Beast', { power: '3', toughness: '3', colors: ['G'], printings: [{ scryfallId: 'beast-33' }] })],
    ]);
    const items = buildRelatedTokenItems(
      t,
      [
        ref('Beast', { scryfallId: 'beast-66' }),
        ref('Beast', { scryfallId: 'beast-63' }),
        ref('Beast'),
      ],
      meta,
      create,
    ).map(row);

    expect(items.map((item) => item.label)).toEqual([
      'Token: 6/6 Beast',
      'Token: 6/3 Beast',
      'Token: 3/3 Beast',
    ]);
    items.forEach((item) => item.onClick!());
    expect(create.mock.calls.map(([r]) => [r.name, r.pt, r.providerId])).toEqual([
      ['Beast', '6/6', 'beast-66'],
      ['Beast', '6/3', 'beast-63'],
      ['Beast', '3/3', ''],
    ]);
  });

  it('forwards tok.typeLine onto request.types when present', () => {
    const create = vi.fn();
    const meta = new Map([
      ['Soldier', lookup('Soldier', { power: '1', toughness: '1', colors: ['W'], typeLine: 'Token Enchantment Creature — Soldier' })],
      ['Heartwood', lookup('Heartwood', { colors: ['R', 'G'], typeLine: '  Token Artifact — Heartwood  ' })],
    ]);
    const [soldier, heartwood] = buildRelatedTokenItems(t, [ref('Soldier'), ref('Heartwood')], meta, create).map(row);

    soldier.onClick!();
    heartwood.onClick!();
    expect(create.mock.calls.map(([r]) => r.types)).toEqual([
      'Token Enchantment Creature — Soldier',
      'Token Artifact — Heartwood',
    ]);
  });

  it('still renders items when no create-token command is available', () => {
    const [item] = buildRelatedTokenItems(t, [ref('Soldier')], tokenMeta, undefined).map(row);
    expect(() => item.onClick!()).not.toThrow();
  });
});

describe('annotating tokens with their card text', () => {
  it('gives a related token its rules text with "Annotate card text on tokens" on, and nothing off', () => {
    const tokenMeta = new Map([['Treasure', lookup('Treasure', { text: 'Sacrifice this artifact: Add one mana of any color.' })]]);
    const create = vi.fn();
    const [annotated] = buildRelatedTokenItems(t, [ref('Treasure')], tokenMeta, create, true).map(row);
    annotated.onClick!();
    expect(create).toHaveBeenLastCalledWith(expect.objectContaining({
      annotation: 'Sacrifice this artifact: Add one mana of any color.',
    }));

    const [plain] = buildRelatedTokenItems(t, [ref('Treasure')], tokenMeta, create).map(row);
    plain.onClick!();
    expect(create).toHaveBeenLastCalledWith(expect.objectContaining({ annotation: '' }));
  });

  it('gives a transformed face its own rules text', () => {
    const faces = [
      { name: 'Delver of Secrets', text: 'At the beginning of your upkeep, look at the top card of your library.' },
      { name: 'Insectile Aberration', text: 'Flying' },
    ];
    const create = vi.fn();
    const [item] = buildTransformItems(t, { layout: 'transform', faces }, 42, 'Delver of Secrets', create, true).map(row);
    item.onClick!();
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ name: 'Insectile Aberration', annotation: 'Flying' }));
  });
});

describe('buildTransformItems', () => {
  const faces = [
    { name: 'Delver of Secrets', power: '1', toughness: '1', colors: ['U'] },
    { name: 'Insectile Aberration', power: '3', toughness: '2', colors: ['U'] },
  ];

  it('offers the other face of a transformable card and targets the source card', () => {
    const create = vi.fn();
    const [front] = buildTransformItems(t, { layout: 'transform', faces }, 42, 'Delver of Secrets', create).map(row);
    expect(front).toEqual({ label: 'Token: Transform into "Insectile Aberration"', onClick: expect.any(Function) });
    front.onClick!();
    expect(create).toHaveBeenCalledWith({
      name: 'Insectile Aberration',
      color: 'u',
      pt: '3/2',
      annotation: '',
      destroyOnZoneChange: false,
      faceDown: false,
      targetCardId: 42,
      targetMode: 'transform_into',
    });

    const [back] = buildTransformItems(t, { layout: 'modal_dfc', faces }, 42, 'Insectile Aberration', vi.fn()).map(row);
    expect(back.label).toBe('Token: Transform into "Delver of Secrets"');
  });

  it.each([
    ['no metadata', undefined, 42],
    ['a non-flipping layout', { layout: 'adventure', faces }, 42],
    ['a single face', { layout: 'transform', faces: faces.slice(0, 1) }, 42],
    ['no server card id', { layout: 'transform', faces }, undefined],
  ])('offers nothing for %s', (_label, meta, cardId) => {
    expect(buildTransformItems(t, meta, cardId, 'Delver of Secrets', vi.fn())).toEqual([]);
  });

  it('targets card id 0, the first id Servatrice hands out', () => {
    const create = vi.fn();
    const [item] = buildTransformItems(t, { layout: 'reversible_card', faces }, 0, 'Delver of Secrets', create).map(row);
    item.onClick!();
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ targetCardId: 0, targetMode: 'transform_into' }));
  });

  it('offers nothing without a create-token command', () => {
    expect(buildTransformItems(t, { layout: 'transform', faces }, 42, 'Delver of Secrets', undefined)).toEqual([]);
  });

  it('builds a Play flipside action from hand with targetZone=hand and routes destination zone by face type', () => {
    const create = vi.fn();
    const mdfcLandFaces = [
      { name: 'Malakir Rebirth', typeLine: 'Instant', colors: ['B'] },
      { name: 'Malakir Mire', typeLine: 'Land', colors: [] },
    ];
    const [landItem] = buildTransformItems(
      t,
      { layout: 'modal_dfc', faces: mdfcLandFaces },
      12,
      'Malakir Rebirth',
      create,
      false,
      { targetZone: ZoneName.HAND, providerId: 'sf-12', labelKey: 'CardMenu.playFlipside', playToStack: true },
    ).map(row);
    expect(landItem.label).toBe('Play "Malakir Mire"');
    landItem.onClick!();
    expect(create).toHaveBeenCalledWith({
      name: 'Malakir Mire',
      color: '',
      pt: '',
      annotation: '',
      destroyOnZoneChange: false,
      faceDown: false,
      providerId: 'sf-12',
      zone: ZoneName.TABLE,
      targetZone: ZoneName.HAND,
      targetCardId: 12,
      targetMode: 'transform_into',
    });

    create.mockClear();
    const mdfcSpellFaces = [
      { name: 'Flamescroll Celebrant', typeLine: 'Creature — Human Shaman', power: '2', toughness: '1', colors: ['R'] },
      { name: 'Revel in Silence', typeLine: 'Instant', colors: ['W'] },
    ];
    const [spellItem] = buildTransformItems(
      t,
      { layout: 'modal_dfc', faces: mdfcSpellFaces },
      13,
      'Flamescroll Celebrant',
      create,
      false,
      { targetZone: ZoneName.HAND, labelKey: 'CardMenu.playFlipside', playToStack: false },
    ).map(row);
    expect(spellItem.label).toBe('Play "Revel in Silence"');
    spellItem.onClick!();
    expect(create).toHaveBeenCalledWith(expect.objectContaining({
      name: 'Revel in Silence',
      zone: ZoneName.STACK,
      targetZone: ZoneName.HAND,
      targetCardId: 13,
      targetMode: 'transform_into',
    }));

    create.mockClear();
    const creatureFaces = [
      { name: 'Delver of Secrets', typeLine: 'Creature — Human Wizard', power: '1', toughness: '1', colors: ['U'] },
      { name: 'Insectile Aberration', typeLine: 'Creature — Human Insect', power: '3', toughness: '2', colors: ['U'] },
    ];
    const [stackCreature] = buildTransformItems(
      t,
      { layout: 'transform', faces: creatureFaces },
      14,
      'Delver of Secrets',
      create,
      false,
      { targetZone: ZoneName.HAND, labelKey: 'CardMenu.playFlipside', playToStack: true },
    ).map(row);
    stackCreature.onClick!();
    expect(create).toHaveBeenCalledWith(expect.objectContaining({
      name: 'Insectile Aberration',
      zone: ZoneName.STACK,
      targetZone: ZoneName.HAND,
      targetCardId: 14,
    }));
  });

  it('plays a land flipside to the battlefield even when its row is the creature row', () => {
    const create = vi.fn();
    const landCreatureFaces = [
      { name: 'Dryad of the Grove', typeLine: 'Creature — Dryad', colors: ['G'] },
      { name: 'Dryad Arbor', typeLine: 'Land Creature — Forest Dryad', colors: ['G'] },
    ];
    const [item] = buildTransformItems(
      t,
      { layout: 'modal_dfc', faces: landCreatureFaces },
      15,
      'Dryad of the Grove',
      create,
      false,
      { targetZone: ZoneName.HAND, labelKey: 'CardMenu.playFlipside', playToStack: true },
    ).map(row);
    item.onClick!();
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ name: 'Dryad Arbor', zone: ZoneName.TABLE }));
  });
});

describe('create all related tokens', () => {
  const tokenMeta = new Map([['Soldier', lookup('Soldier', { power: '1', toughness: '1' })]]);
  const faces = [
    { name: 'Delver of Secrets', power: '1', toughness: '1' },
    { name: 'Insectile Aberration', power: '3', toughness: '2' },
  ];
  const source = (overrides: Partial<RelatedCardSource>): RelatedCardSource => ({
    related: [],
    tokenMeta,
    parentMeta: undefined,
    sourceCardId: 7,
    parentName: 'Delver of Secrets',
    ...overrides,
  });

  const names = (plan: ReturnType<typeof createAllRelated>) => plan.requests.map((r) => r.name);

  it('runs the only related action, prompting for an "x" count', () => {
    expect(createAllRelated(source({ related: [ref('Soldier', { count: '2' })] })).requests.map((r) => r.name))
      .toEqual(['Soldier', 'Soldier']);
    expect(createAllRelated(source({ related: [ref('Treasure', { count: 'x=3', exclude: 'exclude' })] }))).toEqual({
      requests: [],
      prompt: { request: expect.objectContaining({ name: 'Treasure' }), defaultCount: 3 },
      lastToken: expect.objectContaining({ name: 'Treasure' }),
    });
    const transform = createAllRelated(source({ parentMeta: { layout: 'transform', faces } }));
    expect(transform.requests)
      .toEqual([expect.objectContaining({ name: 'Insectile Aberration', targetCardId: 7, targetMode: 'transform_into' })]);
    expect(transform.lastToken).toBeUndefined();
    expect(createAllRelated(source({ related: [ref('Aura', { attach: 'attach' })] })).lastToken).toBeUndefined();
  });

  it('runs the one relation that is neither excluded nor attaching, prompting for an "x" count', () => {
    const related = [ref('Soldier', { exclude: 'exclude' }), ref('Aura', { attach: 'attach' }), ref('Treasure', { count: 'x' })];
    expect(createAllRelated(source({ related }))).toEqual({
      requests: [],
      prompt: { request: expect.objectContaining({ name: 'Treasure' }), defaultCount: 1 },
      lastToken: expect.objectContaining({ name: 'Treasure' }),
    });
    expect(names(createAllRelated(source({ related: [ref('Soldier', { exclude: 'exclude' }), ref('Clue', { count: '2' })] }))))
      .toEqual(['Clue', 'Clue']);
  });

  it('creates every non-attaching, fixed-count relation when all are excluded', () => {
    const related = [
      ref('Soldier', { exclude: 'exclude', count: '2' }),
      ref('Treasure', { exclude: 'exclude', count: 'x' }),
      ref('Aura', { exclude: 'exclude', attach: 'attach' }),
      ref('Clue', { exclude: 'exclude' }),
    ];
    expect(createAllRelated(source({ related, parentMeta: { layout: 'transform', faces } }))).toEqual({
      requests: ['Soldier', 'Soldier', 'Clue'].map((name) => expect.objectContaining({ name })),
      lastToken: expect.objectContaining({ name: 'Soldier' }),
    });
  });

  it('otherwise creates every relation that is neither excluded, attaching nor asks for a count', () => {
    const plan = createAllRelated(source({
      related: [
        ref('Soldier', { count: '2' }),
        ref('Treasure', { count: 'x' }),
        ref('Aura', { attach: 'attach' }),
        ref('Clue'),
        ref('Food', { exclude: 'exclude' }),
      ],
      parentMeta: { layout: 'transform', faces },
    }));
    expect(plan.prompt).toBeUndefined();
    expect(names(plan)).toEqual(['Soldier', 'Soldier', 'Clue']);
    expect(plan.lastToken).toMatchObject({ name: 'Soldier' });
  });

  it('treats an empty exclude, attach or persistent attribute as set', () => {
    expect(createAllRelated(source({ related: [ref('Soldier', { persistent: '' })] })).requests)
      .toEqual([expect.objectContaining({ name: 'Soldier', destroyOnZoneChange: false })]);
    const related = [ref('Soldier', { exclude: '' }), ref('Aura', { attach: '' }), ref('Clue', { count: '2' })];
    expect(names(createAllRelated(source({ related })))).toEqual(['Clue', 'Clue']);
    expect(names(createAllRelated(source({ related: related.map((r) => ({ ...r, exclude: '' })) })))).toEqual(['Soldier', 'Clue', 'Clue']);
    expect(createAllRelated(source({ related: [ref('Aura', { attach: '' })] })).lastToken).toBeUndefined();
  });

  it('builds "Create another token" from the token\'s card, not from the relation', () => {
    const spirit = lookup('Spirit', {
      power: '1', toughness: '1', colors: ['W', 'B'], text: 'Flying',
      pinnedPrintingId: 'spirit-id', printings: [{ scryfallId: 'other-id' }],
    });
    const tokenMeta = new Map([['Spirit', spirit]]);
    const plan = createAllRelated(source({ related: [ref('Spirit', { persistent: 'persistent' })], tokenMeta }));
    expect(plan.requests).toEqual([expect.objectContaining({ color: 'm', destroyOnZoneChange: false })]);
    expect(plan.lastToken).toEqual({
      name: 'Spirit', color: 'w', pt: '1/1', annotation: '', destroyOnZoneChange: true, faceDown: false, providerId: 'spirit-id',
    });
    const each = createAllRelated(source({
      related: [ref('Spirit', { persistent: '' }), ref('Clue')],
      tokenMeta,
      annotate: true,
    }));
    expect(each.lastToken).toEqual({
      name: 'Spirit', color: 'w', pt: '1/1', annotation: 'Flying', destroyOnZoneChange: true, faceDown: false, providerId: 'spirit-id',
    });
  });

  it('reads counts as the cards.xml parser does', () => {
    expect([undefined, '3', '0', 'x', 'x=4', 'x=0'].map((count) => relationCount({ count }))).toEqual([
      { variable: false, count: 1 },
      { variable: false, count: 3 },
      { variable: false, count: 1 },
      { variable: true, count: 1 },
      { variable: true, count: 4 },
      { variable: true, count: 1 },
    ]);
  });

  it('passes ref.scryfallId through createAllRelated requests and lastToken', () => {
    const beast66 = lookup('Beast', { power: '6', toughness: '6', colors: ['G'] });
    const meta = new Map([['beast-66', beast66]]);
    const plan = createAllRelated(source({
      related: [ref('Beast', { scryfallId: 'beast-66' })],
      tokenMeta: meta,
    }));
    expect(plan.requests).toEqual([expect.objectContaining({ name: 'Beast', pt: '6/6', color: 'g', providerId: 'beast-66' })]);
    expect(plan.lastToken).toEqual(expect.objectContaining({ name: 'Beast', pt: '6/6', color: 'g', providerId: 'beast-66' }));
  });

  const CREATE_ALL = { shortcut: 'Ctrl+Shift+K', keyShortcuts: 'Control+Shift+K' };

  it('puts the create-all hint on the only item, or on "All tokens"', () => {
    const createAll = vi.fn();
    const single = buildRelatedActionItems(t, source({ related: [ref('Soldier')] }), vi.fn(), CREATE_ALL, createAll).map(row);
    expect(single.map((i) => [i.label, i.shortcut, i.keyShortcuts])).toEqual([['Token: 1/1 Soldier', 'Ctrl+Shift+K', 'Control+Shift+K']]);
    single[0].onClick!();
    expect(createAll).toHaveBeenCalledTimes(1);
    createAll.mockClear();

    const create = vi.fn();
    const many = buildRelatedActionItems(
      t,
      source({ related: [ref('Soldier'), ref('Treasure', { count: 'x' })], parentMeta: { layout: 'transform', faces } }),
      create,
      CREATE_ALL,
      createAll,
    ).map(row);
    expect(many.map((i) => [i.label, i.shortcut])).toEqual([
      ['Token: 1/1 Soldier', undefined],
      ['Token: X Treasure', undefined],
      ['Token: Transform into "Insectile Aberration"', undefined],
      ['All tokens', 'Ctrl+Shift+K'],
    ]);
    many[3].onClick!();
    expect(createAll).toHaveBeenCalledTimes(1);
    expect(create).not.toHaveBeenCalled();
  });

  it('offers nothing for a card without relations, and no hint when unbound', () => {
    expect(buildRelatedActionItems(t, source({}), vi.fn(), CREATE_ALL, vi.fn())).toEqual([]);
    const noShortcut = { shortcut: '', keyShortcuts: '' };
    const [item] = buildRelatedActionItems(t, source({ related: [ref('Soldier')] }), vi.fn(), noShortcut, vi.fn());
    expect(row(item).shortcut).toBeUndefined();
  });
});

describe('buildRelatedViewItems', () => {
  const known = new Set(['Spark Elemental']);
  const resolvable = (name: string) => known.has(name);

  it('lists every relation, related and reverse-related, in order after a separator', () => {
    const onView = vi.fn();
    const items = buildRelatedViewItems(
      t,
      [ref('Missing Card'), ref('Spark Elemental', { origin: 'reverse-related' })],
      resolvable,
      onView,
    );
    expect(items[0]).toEqual({ divider: true });
    const submenu = row(items[1]).submenu ?? [];
    expect(row(items[1]).label).toBe('View related cards');
    expect(submenu.map((i) => row(i).label)).toEqual(['Missing Card', 'Spark Elemental']);

    row(submenu[1]).onClick?.();
    expect(onView).toHaveBeenCalledWith(expect.objectContaining({ name: 'Spark Elemental' }));
  });

  it('is empty unless at least one relation resolves', () => {
    expect(buildRelatedViewItems(t, [ref('Missing Card')], resolvable, vi.fn())).toEqual([]);
    expect(buildRelatedViewItems(t, [], resolvable, vi.fn())).toEqual([]);
  });
});

describe('tokens the server lists for the source card', () => {
  const plant = (over: Partial<CardSupportToken> = {}): CardSupportToken => ({
    script: 'g_0_2_plant_defender', name: 'Plant Token', color: 'g', pt: '0/2', annotation: 'Defender',
    types: 'Creature Plant Defender', ...over,
  });
  // The name lookup knows only the 0/1 Plant, which is the wrong token for Dowsing Dagger.
  const tokenMeta = new Map([
    ['Plant', lookup('Plant', { power: '0', toughness: '1', colors: ['G'], typeLine: 'Token Creature — Plant' })],
  ]);
  const related = [ref('Plant')];
  const make = (supportTokens: readonly CardSupportToken[] | null | undefined) => {
    const onCreate = vi.fn();
    const items = buildRelatedTokenItems(t, related, tokenMeta, onCreate, false, supportTokens).map(row);
    return { items, onCreate };
  };

  it('offers the 0/2 Plant by its script, with the rest of the description for an older server', () => {
    const { items, onCreate } = make([plant()]);
    expect(items.map((i) => i.label)).toEqual(['Token: 0/2 Plant']);
    items[0].onClick?.();
    expect(onCreate).toHaveBeenCalledTimes(1);
    expect(onCreate).toHaveBeenCalledWith(expect.objectContaining({
      name: 'Plant Token', color: 'g', pt: '0/2', annotation: 'Defender', types: 'Creature Plant Defender',
      tokenScript: 'g_0_2_plant_defender', providerId: '',
    }));
  });

  it('keeps today\'s name-based items with no list, null or an empty list', () => {
    for (const none of [undefined, null, []]) {
      const { items, onCreate } = make(none);
      expect(items.map((i) => i.label)).toEqual(['Token: 0/1 Plant']);
      items[0].onClick?.();
      expect(onCreate.mock.calls[0][0]).not.toHaveProperty('tokenScript');
    }
  });

  it('keeps attach relations and takes the count from the matching relation', () => {
    const onCreate = vi.fn();
    const items = buildRelatedTokenItems(
      t, [ref('Plant', { count: '2' }), ref('Wicked Role', { attach: 'attach' })], tokenMeta, onCreate, false, [plant()],
    ).map(row);
    expect(items.map((i) => i.label)).toEqual(['Token: 2x 0/2 Plant', 'Token: Wicked Role']);
    items[0].onClick?.();
    expect(onCreate).toHaveBeenCalledTimes(2);
    expect(onCreate.mock.calls.every(([r]) => r.tokenScript === 'g_0_2_plant_defender')).toBe(true);
  });

  it('creates the listed tokens for "create all"', () => {
    const source: RelatedCardSource = {
      related, tokenMeta, parentMeta: undefined, sourceCardId: 3, parentName: 'Dowsing Dagger', supportTokens: [plant()],
    };
    const { requests } = createAllRelated(source);
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({ tokenScript: 'g_0_2_plant_defender', pt: '0/2' });
    expect(createAllRelated({ ...source, supportTokens: null }).requests[0]).toMatchObject({ pt: '0/1' });
  });

  it('keeps related tokens the server cannot list, such as a Clue from investigating', () => {
    const refs = [ref('Plant'), ref('Clue')];
    const items = buildRelatedTokenItems(t, refs, tokenMeta, vi.fn(), false, [plant()]).map(row);
    expect(items.map((i) => i.label)).toEqual(['Token: 0/2 Plant', 'Token: Clue']);
    const { requests } = createAllRelated({
      related: refs, tokenMeta, parentMeta: undefined, sourceCardId: 3, parentName: 'Made Up', supportTokens: [plant()],
    });
    expect(requests.map((r) => r.tokenScript ?? r.name)).toEqual(['g_0_2_plant_defender', 'Clue']);
  });

  it('still asks how many for a single X token, and skips excluded ones', () => {
    const source = { tokenMeta, parentMeta: undefined, sourceCardId: 3, parentName: 'Made Up', supportTokens: [plant()] };
    const asked = createAllRelated({ ...source, related: [ref('Plant', { count: 'x=3' })] });
    expect(asked.requests).toEqual([]);
    expect(asked.prompt).toMatchObject({ defaultCount: 3, request: { tokenScript: 'g_0_2_plant_defender' } });
    const skipped = createAllRelated({ ...source, related: [ref('Plant', { exclude: 'exclude' }), ref('Clue')] });
    expect(skipped.requests.map((r) => r.name)).toEqual(['Clue']);
  });
});
