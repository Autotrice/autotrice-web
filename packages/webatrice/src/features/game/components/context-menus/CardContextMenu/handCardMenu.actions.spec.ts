import { ZoneName } from '@autotrice/sockatrice';
import type { ActionId } from '@app/feature-widgets/shortcuts';
import { catalogT } from '../../../__test-utils__/catalogT';
import menuText from '../menus.i18n.json';
import zoneText from '../../../dialogs/shared/zoneLabels.i18n.json';

import type { SeatCardMenuState } from '../../../hooks/dialogs/gameDialogs.types';
import { makeCardKey } from '../../../utils/CardRegistry/CardRegistryContext';
import type { ContextMenuItem as CardMenuItem } from '../ContextMenu/ContextMenu';
import {
  hasMorphOrDisguise,
  playCardMove,
  resolveHandOrZoneCardMenu,
  selectedHiddenZoneCards,
  type HandOrZoneCardMenuDeps,
} from './handCardMenu.actions';

const menuShortcut = (id: ActionId) => ({ shortcut: `<${id}>`, keyShortcuts: '' });
const t = catalogT(menuText, zoneText);

const OWNER = 1;
const card = (id: string, name: string) => ({ id, name, scryfallId: `sf-${id}` });
const HAND = [card('10', 'Island'), card('11', 'Grizzly Bears'), card('12', 'Shock')];
const LIBRARY = [card('20', 'Forest'), card('21', 'Llanowar Elves')];
const SIDEBOARD = [card('30', 'Naturalize')];
const META: Record<string, { typeLine: string }> = {
  'Island': { typeLine: 'Basic Land — Island' },
  'Grizzly Bears': { typeLine: 'Creature — Bear' },
  'Shock': { typeLine: 'Instant' },
  'Llanowar Elves': { typeLine: 'Creature — Elf Druid' },
};

const handMenu = (cardId: string): SeatCardMenuState => ({ kind: 'hand', playerId: OWNER, cardId, x: 5, y: 6 });
const libraryViewMenu = (cardId: string, zone: string = ZoneName.DECK): SeatCardMenuState => ({
  kind: 'zoneView',
  playerId: OWNER,
  zone,
  cardId,
  cardName: [...LIBRARY, ...SIDEBOARD].find((c) => c.id === cardId)?.name ?? 'From view',
  x: 7,
  y: 8,
  viewCardIds: ['20', '21'],
  columnCardIds: ['21'],
});

function makeDeps(overrides: Partial<HandOrZoneCardMenuDeps> = {}): HandOrZoneCardMenuDeps {
  return {
    t,
    menu: handMenu('11'),
    ownerId: OWNER,
    menuShortcut,
    canModify: true,
    revealTargets: [{ playerId: 2, name: 'Bob' }],
    handCards: HAND,
    zoneViewCards: LIBRARY,
    handSelection: null,
    setHandSelection: vi.fn(),
    selectedCardKeys: new Set(),
    setSelectedCardKeys: vi.fn(),
    cardMeta: (name) => META[name],
    deckSize: 40,
    moveCards: vi.fn(),
    revealCards: vi.fn(),
    cloneCard: vi.fn(),
    promptMoveXFromTop: vi.fn(),
    startArrow: vi.fn(),
    relatedViewItems: () => [],
    tokenItems: () => [],
    close: vi.fn(),
    ...overrides,
  };
}

function click(items: CardMenuItem[], ...path: string[]) {
  let level = items;
  let found: Exclude<CardMenuItem, { divider: true }> | undefined;
  for (const label of path) {
    found = level.find((i): i is Exclude<CardMenuItem, { divider: true }> => 'label' in i && i.label === label);
    if (!found) {
      throw new Error(`no item ${label}`);
    }
    level = found.submenu ?? [];
  }
  found!.onClick!();
}

function itemsOf(deps: HandOrZoneCardMenuDeps): CardMenuItem[] {
  const popup = resolveHandOrZoneCardMenu(deps);
  if (!popup) {
    throw new Error('menu did not resolve');
  }
  return popup.items;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('resolveHandOrZoneCardMenu', () => {
  it('renders nothing for other seat menus', () => {
    expect(resolveHandOrZoneCardMenu(makeDeps({ menu: null }))).toBeNull();
    expect(resolveHandOrZoneCardMenu(makeDeps({
      menu: { kind: 'battlefield', playerId: OWNER, cardId: '1', x: 0, y: 0 },
    }))).toBeNull();
  });

  it('anchors at the click and names the menu after the card', () => {
    const popup = resolveHandOrZoneCardMenu(makeDeps())!;
    expect(popup.anchor).toEqual({ x: 5, y: 6 });
    expect(popup.label).toBe('Grizzly Bears');
  });

  it('acts on the clicked card when it is outside the hand selection', () => {
    const deps = makeDeps({ handSelection: { zone: 'hand', ids: new Set(['10', '12']) } });
    click(itemsOf(deps), 'Move to', 'Graveyard');
    expect(deps.moveCards).toHaveBeenCalledWith(ZoneName.HAND, [11], { zone: ZoneName.GRAVE, reversed: false });
    expect(deps.close).toHaveBeenCalledTimes(1);
  });

  it('acts on the whole hand selection when the clicked card is part of it', () => {
    const deps = makeDeps({ handSelection: { zone: 'hand', ids: new Set(['10', '11']) } });
    click(itemsOf(deps), 'Move to', 'Bottom of library in random order');
    expect(deps.moveCards).toHaveBeenCalledWith(ZoneName.HAND, [10, 11], { zone: ZoneName.DECK, reversed: true, shuffleMoved: true });
  });

  it('moves each target onto the battlefield in its own row, with its P/T and cipt', () => {
    const deps = makeDeps({
      handSelection: { zone: 'hand', ids: new Set(['10', '11', '12']) },
      cardMeta: (name) => ({ ...META[name], ...(name === 'Grizzly Bears' && { pt: '2/2' }), ...(name === 'Island' && { cipt: true }) }),
    });
    click(itemsOf(deps), 'Move to', 'Table');
    expect(vi.mocked(deps.moveCards!).mock.calls).toEqual([
      [ZoneName.HAND, [{ id: 10, tapped: true }], { zone: ZoneName.TABLE, index: 'end', row: 2 }],
      [ZoneName.HAND, [{ id: 11, pt: '2/2' }], { zone: ZoneName.TABLE, index: 'end', row: 0 }],
      [ZoneName.HAND, [12], { zone: ZoneName.TABLE, index: 'end', row: 1 }],
    ]);
  });

  it('acts on the selected cards of a zone view that include the clicked card', () => {
    const deps = makeDeps({
      menu: libraryViewMenu('21'),
      selectedCardKeys: new Set([makeCardKey(OWNER, ZoneName.DECK, 20), makeCardKey(OWNER, ZoneName.DECK, 21)]),
    });
    click(itemsOf(deps), 'Move to', 'Exile');
    expect(deps.moveCards).toHaveBeenCalledWith(ZoneName.DECK, [20, 21], { zone: ZoneName.EXILE, reversed: false });
  });

  it('refuses a library move when the view no longer shows the clicked card, and refreshes instead (#148)', () => {
    const onStaleLibraryView = vi.fn();
    const deps = makeDeps({
      menu: libraryViewMenu('21'),
      zoneViewCards: [card('20', 'Forest'), card('21', 'Island')],
      onStaleLibraryView,
    });
    click(itemsOf(deps), 'Move to', 'Hand');
    expect(deps.moveCards).not.toHaveBeenCalled();
    expect(onStaleLibraryView).toHaveBeenCalledTimes(1);
  });

  it('refuses a library move when the clicked card left the view (#148)', () => {
    const onStaleLibraryView = vi.fn();
    const deps = makeDeps({ menu: libraryViewMenu('21'), zoneViewCards: [card('20', 'Forest')], onStaleLibraryView });
    click(itemsOf(deps), 'Move to', 'Hand');
    expect(deps.moveCards).not.toHaveBeenCalled();
    expect(onStaleLibraryView).toHaveBeenCalledTimes(1);
  });

  it('reads a sideboard view\'s cards from the sideboard', () => {
    const deps = makeDeps({ menu: libraryViewMenu('30', ZoneName.SIDEBOARD), zoneViewCards: SIDEBOARD });
    click(itemsOf(deps), 'Move to', 'Hand');
    expect(deps.moveCards).toHaveBeenCalledWith(ZoneName.SIDEBOARD, [30], { zone: ZoneName.HAND, reversed: false });
  });

  it('plays each target to the row its type line picks, one move per card', () => {
    const deps = makeDeps({ handSelection: { zone: 'hand', ids: new Set(['10', '11', '12']) } });
    click(itemsOf(deps), 'Play');
    expect(vi.mocked(deps.moveCards!).mock.calls).toEqual([
      [ZoneName.HAND, [12], { zone: ZoneName.STACK, index: 'end' }],
      [ZoneName.HAND, [11], { zone: ZoneName.TABLE, index: 'end', row: 0 }],
      [ZoneName.HAND, [10], { zone: ZoneName.TABLE, index: 'end', row: 2 }],
    ]);
  });

  it.each([ZoneName.DECK, ZoneName.SIDEBOARD])('plays positional cards descending from %s', (zone) => {
    const deps = makeDeps({
      menu: libraryViewMenu('21', zone),
      zoneViewCards: LIBRARY,
      selectedCardKeys: new Set([makeCardKey(OWNER, zone, 20), makeCardKey(OWNER, zone, 21)]),
    });
    click(itemsOf(deps), 'Play');
    expect(vi.mocked(deps.moveCards!).mock.calls.map((call) => call[1])).toEqual([[21], [20]]);
  });

  it('plays an Island to the battlefield, not the stack, before its card metadata has loaded (#2071)', () => {
    const deps = makeDeps({ playToStack: true, menu: handMenu('10'), cardMeta: () => undefined });
    click(itemsOf(deps), 'Play');
    expect(deps.moveCards).toHaveBeenCalledWith(ZoneName.HAND, [10], { zone: ZoneName.TABLE, index: 'end', row: 2 });
    expect(deps.moveCards).not.toHaveBeenCalledWith(ZoneName.HAND, [10], expect.objectContaining({ zone: ZoneName.STACK }));
  });

  it('honours playToStack for menu Play while lands and face-down cards stay on the table', () => {
    const deps = makeDeps({ playToStack: true, handSelection: { zone: 'hand', ids: new Set(['10', '11']) } });
    click(itemsOf(deps), 'Play');
    expect(deps.moveCards).toHaveBeenCalledWith(ZoneName.HAND, [11], { zone: ZoneName.STACK, index: 'end' });
    expect(deps.moveCards).toHaveBeenCalledWith(ZoneName.HAND, [10], { zone: ZoneName.TABLE, index: 'end', row: 2 });
    vi.mocked(deps.moveCards!).mockClear();
    click(itemsOf(deps), 'Play Face Down');
    expect(vi.mocked(deps.moveCards!).mock.calls.every((call) => call[2].zone === ZoneName.TABLE)).toBe(true);
  });

  it('plays a creature with its printed P/T', () => {
    const deps = makeDeps({ cardMeta: () => ({ typeLine: 'Creature — Bear', pt: '2/2' }) });
    click(itemsOf(deps), 'Play');
    expect(deps.moveCards).toHaveBeenCalledWith(
      ZoneName.HAND,
      [{ id: 11, pt: '2/2' }],
      { zone: ZoneName.TABLE, index: 'end', row: 0 },
    );
  });

  it('plays face down to row 2', () => {
    const deps = makeDeps({ menu: handMenu('12') });
    click(itemsOf(deps), 'Play Face Down');
    expect(deps.moveCards).toHaveBeenCalledWith(
      ZoneName.HAND,
      [{ id: 12, faceDown: true }],
      { zone: ZoneName.TABLE, index: 'end', row: 0 },
    );
  });

  it('reveals the targets to one player or to everyone', () => {
    const deps = makeDeps();
    const items = itemsOf(deps);
    click(items, 'Reveal to...', 'Bob');
    click(items, 'Reveal to...', 'All players');
    expect(vi.mocked(deps.revealCards!).mock.calls).toEqual([
      [ZoneName.HAND, 2, [11]],
      [ZoneName.HAND, -1, [11]],
    ]);
  });

  it('clones each target onto the table', () => {
    const deps = makeDeps();
    click(itemsOf(deps), 'Clone');
    expect(deps.cloneCard).toHaveBeenCalledWith({
      name: 'Grizzly Bears', providerId: 'sf-11', color: '', pt: '', annotation: '', y: 0,
    });
  });

  it('copies with the printed characteristics, ignoring the live card\'s counters and annotation', () => {
    const deps = makeDeps({
      handCards: [{
        id: '11', name: 'Grizzly Bears', scryfallId: 'sf-11', annotation: '+2/+2 pump', counters: [{ id: 1, value: 2 }],
      }],
      cardMeta: () => ({ typeLine: 'Creature — Bear', pt: '2/2', colors: ['G'] }),
    });
    click(itemsOf(deps), 'Copy');
    expect(deps.cloneCard).toHaveBeenCalledWith({
      name: 'Grizzly Bears', providerId: 'sf-11', color: 'G', pt: '2/2', annotation: '', y: 0,
    });
  });

  it('copies every selected card, one command each in selection order', () => {
    const deps = makeDeps({
      handSelection: { zone: 'hand', ids: new Set(['10', '11']) },
      cardMeta: (name) => (name === 'Grizzly Bears'
        ? { typeLine: 'Creature — Bear', pt: '2/2', colors: ['G'] }
        : { typeLine: 'Basic Land — Island', colors: ['U'] }),
    });
    click(itemsOf(deps), 'Copy');
    expect(vi.mocked(deps.cloneCard!).mock.calls).toEqual([
      [{ name: 'Island', providerId: 'sf-10', color: 'U', pt: '', annotation: '', y: 0 }],
      [{ name: 'Grizzly Bears', providerId: 'sf-11', color: 'G', pt: '2/2', annotation: '', y: 0 }],
    ]);
  });

  it('leaves Clone\'s payload unchanged', () => {
    const deps = makeDeps({
      handCards: [{
        id: '11', name: 'Grizzly Bears', scryfallId: 'sf-11', annotation: '+2/+2 pump', counters: [{ id: 1, value: 2 }],
      }],
      cardMeta: () => ({ typeLine: 'Creature — Bear', pt: '2/2', colors: ['G'] }),
    });
    click(itemsOf(deps), 'Clone');
    expect(deps.cloneCard).toHaveBeenCalledWith({
      name: 'Grizzly Bears', providerId: 'sf-11', color: '', pt: '', annotation: '', y: 0,
    });
  });

  it('never copies a face-down card, which would expose its hidden identity', () => {
    const deps = makeDeps({
      menu: libraryViewMenu('21'),
      zoneViewCards: [
        { ...card('20', 'Forest'), faceDown: true },
        card('21', 'Llanowar Elves'),
      ],
      selectedCardKeys: new Set([
        makeCardKey(OWNER, ZoneName.DECK, 20),
        makeCardKey(OWNER, ZoneName.DECK, 21),
      ]),
      cardMeta: (name) => (name === 'Llanowar Elves'
        ? { typeLine: 'Creature — Elf Druid', pt: '1/1', colors: ['G'] }
        : undefined),
    });
    click(itemsOf(deps), 'Copy');
    expect(vi.mocked(deps.cloneCard!).mock.calls).toEqual([
      [{ name: 'Llanowar Elves', providerId: 'sf-21', color: 'G', pt: '1/1', annotation: '', y: 0 }],
    ]);
  });

  it('asks how deep before moving into the library', () => {
    const deps = makeDeps({ menu: libraryViewMenu('21') });
    click(itemsOf(deps), 'Move to', 'X cards from the top of library...');
    expect(deps.promptMoveXFromTop).toHaveBeenCalledWith({
      cardIds: [21], cardName: 'Llanowar Elves', deckSize: 40, fromZone: ZoneName.DECK,
    });
  });

  it('moves the whole selection X cards from the top in one move', () => {
    const deps = makeDeps({ handSelection: { zone: 'hand', ids: new Set(['10', '11']) } });
    click(itemsOf(deps), 'Move to', 'X cards from the top of library...');
    expect(deps.promptMoveXFromTop).toHaveBeenCalledWith({
      cardIds: [10, 11], cardName: 'Grizzly Bears', deckSize: 40, fromZone: ZoneName.HAND,
    });
  });

  it('starts an arrow from a hand card', () => {
    const deps = makeDeps();
    click(itemsOf(deps), 'Draw arrow...');
    expect(deps.startArrow).toHaveBeenCalledWith({ sourceCardId: 11, sourceCardName: 'Grizzly Bears', sourceZone: ZoneName.HAND });
  });

  it('selects the whole hand, or the view and its column', () => {
    const hand = makeDeps();
    click(itemsOf(hand), 'Select All');
    expect(hand.setHandSelection).toHaveBeenCalledWith({ zone: 'hand', ids: new Set(['10', '11', '12']) });

    const view = makeDeps({ menu: libraryViewMenu('21') });
    const items = itemsOf(view);
    click(items, 'Select All');
    click(items, 'Select Column');
    expect(vi.mocked(view.setSelectedCardKeys).mock.calls).toEqual([
      [new Set([makeCardKey(OWNER, ZoneName.DECK, 20), makeCardKey(OWNER, ZoneName.DECK, 21)])],
      [new Set([makeCardKey(OWNER, ZoneName.DECK, 21)])],
    ]);
  });

  it('selects every hand card with the clicked card\'s name', () => {
    const handCards = [card('40', 'Forest'), card('41', 'Forest'), card('42', 'Island')];
    const deps = makeDeps({ menu: handMenu('40'), handCards });
    click(itemsOf(deps), 'Select Same Name');
    expect(deps.setHandSelection).toHaveBeenCalledWith({ zone: 'hand', ids: new Set(['40', '41']) });
  });

  it('selects only the matching view ids by name, and keeps the selection when nothing matches', () => {
    const view = makeDeps({
      menu: libraryViewMenu('20'),
      zoneViewCards: [card('20', 'Forest'), card('21', 'Forest'), card('22', 'Llanowar Elves')],
    });
    click(itemsOf(view), 'Select Same Name');
    expect(view.setSelectedCardKeys).toHaveBeenCalledWith(new Set([
      makeCardKey(OWNER, ZoneName.DECK, 20),
      makeCardKey(OWNER, ZoneName.DECK, 21),
    ]));

    const none = makeDeps({ menu: libraryViewMenu('21'), zoneViewCards: [card('20', 'Forest')] });
    click(itemsOf(none), 'Select Same Name');
    expect(none.setSelectedCardKeys).not.toHaveBeenCalled();
  });

  it('asks for related and token items by the clicked card\'s name', () => {
    const relatedViewItems = vi.fn(() => []);
    const tokenItems = vi.fn(() => []);
    resolveHandOrZoneCardMenu(makeDeps({ menu: handMenu('12'), relatedViewItems, tokenItems }));
    expect(relatedViewItems).toHaveBeenCalledWith('Shock');
    expect(tokenItems).toHaveBeenCalledWith('Shock');
  });

  it('includes playFlipsideItem for a hand card and closes the menu when clicked', () => {
    const onFlipPlay = vi.fn();
    const playFlipsideItem = vi.fn(() => ({ label: 'Play "Backside"', onClick: onFlipPlay }));
    const deps = makeDeps({ menu: handMenu('11'), playFlipsideItem });
    click(itemsOf(deps), 'Play "Backside"');
    expect(playFlipsideItem).toHaveBeenCalledWith({ id: 11, name: 'Grizzly Bears', scryfallId: 'sf-11' });
    expect(onFlipPlay).toHaveBeenCalledTimes(1);
    expect(deps.close).toHaveBeenCalledTimes(1);
  });
});

describe('playCardMove', () => {
  it.each([false, true])('casts a spell // land modal card on the stack by default (playToStack %s)', (playToStack) => {
    // the importer files such a card under the land row (tableRow 0); its front face is the sorcery
    const meta = { typeLine: 'Sorcery // Land', tableRow: 0 };
    expect(playCardMove(1, meta, { playToStack }).to).toEqual({ zone: ZoneName.STACK, index: 'end' });
  });

  it('sends only row 3 to the stack from the menu, and all but lands on double-click', () => {
    expect(playCardMove(1, { typeLine: 'Sorcery' }).to).toEqual({ zone: ZoneName.STACK, index: 'end' });
    expect(playCardMove(1, { typeLine: 'Creature — Bear' }).to).toEqual({ zone: ZoneName.TABLE, index: 'end', row: 0 });
    expect(playCardMove(1, { typeLine: 'Creature — Bear' }, { playToStack: true }).to)
      .toEqual({ zone: ZoneName.STACK, index: 'end' });
    expect(playCardMove(1, { typeLine: 'Land' }, { playToStack: true }).to)
      .toEqual({ zone: ZoneName.TABLE, index: 'end', row: 2 });
  });

  it('never sends a land to the stack, whatever row the database files it under', () => {
    // a land creature (Dryad Arbor) is stored in the creature row
    expect(playCardMove(1, { typeLine: 'Land Creature — Forest Dryad', tableRow: 2, pt: '1/1' }, { playToStack: true }).to)
      .toEqual({ zone: ZoneName.TABLE, index: 'end', row: 0 });
    // a land misfiled in the spell row still is a land play
    expect(playCardMove(1, { typeLine: 'Legendary Land', tableRow: 3 }, { playToStack: true }).to)
      .toEqual({ zone: ZoneName.TABLE, index: 'end', row: 1 });
  });

  it('plays a basic land by its name before its metadata loads, and still casts other cards (#2071)', () => {
    // a basic land is a land by name, in the land row, with no metadata at all
    expect(playCardMove(1, undefined, { playToStack: true, cardName: 'Island' }).to)
      .toEqual({ zone: ZoneName.TABLE, index: 'end', row: 2 });
    expect(playCardMove(1, undefined, { playToStack: true, cardName: 'Snow-Covered Forest' }).to)
      .toEqual({ zone: ZoneName.TABLE, index: 'end', row: 2 });
    // any other card without metadata is still cast, as before
    expect(playCardMove(1, undefined, { playToStack: true, cardName: 'Unknown Card' }).to.zone).toBe(ZoneName.STACK);
    // known non-lands still go to the stack
    expect(playCardMove(1, { typeLine: 'Instant' }, { cardName: 'Island' }).to).toEqual({ zone: ZoneName.STACK, index: 'end' });
  });

  it('lands a face-up card with its printed P/T, tapped when cipt', () => {
    expect(playCardMove(1, { typeLine: 'Creature — Bear', pt: '2/2' }).card).toEqual({ id: 1, pt: '2/2' });
    expect(playCardMove(1, { typeLine: 'Land', cipt: true }).card).toEqual({ id: 1, tapped: true });
    expect(playCardMove(1, { typeLine: 'Artifact' }).card).toBe(1);
    expect(playCardMove(1, { typeLine: 'Creature — Bear', pt: '2/2', cipt: true }, { faceDown: true }).card)
      .toEqual({ id: 1, faceDown: true });
  });

  it('resolves a stack card: instants and sorceries to the graveyard, the rest to the battlefield', () => {
    expect(playCardMove(1, { typeLine: 'Instant' }, { fromStack: true }))
      .toEqual({ card: 1, to: { zone: ZoneName.GRAVE, index: 'end' } });
    expect(playCardMove(1, { typeLine: 'Creature — Bear', pt: '2/2' }, { fromStack: true, playToStack: true }))
      .toEqual({ card: { id: 1, pt: '2/2' }, to: { zone: ZoneName.TABLE, index: 'end', row: 0 } });
  });

  it('puts a face-down card in row 2 whatever its type', () => {
    expect(playCardMove(1, { typeLine: 'Instant' }, { faceDown: true })).toEqual({
      card: { id: 1, faceDown: true },
      to: { zone: ZoneName.TABLE, index: 'end', row: 0 },
    });
  });
});

describe('selectedHiddenZoneCards', () => {
  it('takes the hand selection first', () => {
    expect(selectedHiddenZoneCards(OWNER, { zone: 'hand', ids: new Set(['10', 'x', '12']) }, new Set()))
      .toEqual({ zone: ZoneName.HAND, cardIds: [10, 12] });
  });

  it('takes the selected cards of one of the seat\'s library or sideboard views', () => {
    const keys = new Set([makeCardKey(OWNER, ZoneName.SIDEBOARD, 30), makeCardKey(OWNER, ZoneName.SIDEBOARD, 31)]);
    expect(selectedHiddenZoneCards(OWNER, null, keys)).toEqual({ zone: ZoneName.SIDEBOARD, cardIds: [30, 31] });
  });

  it('ignores a selection elsewhere, on another seat, or across zones', () => {
    expect(selectedHiddenZoneCards(OWNER, { zone: 'battlefield', ids: new Set(['1']) }, new Set())).toBeNull();
    expect(selectedHiddenZoneCards(OWNER, null, new Set([makeCardKey(OWNER, ZoneName.GRAVE, 1)]))).toBeNull();
    expect(selectedHiddenZoneCards(OWNER, null, new Set([makeCardKey(2, ZoneName.DECK, 1)]))).toBeNull();
    expect(selectedHiddenZoneCards(OWNER, null, new Set([
      makeCardKey(OWNER, ZoneName.DECK, 1),
      makeCardKey(OWNER, ZoneName.SIDEBOARD, 2),
    ]))).toBeNull();
  });
});

describe('face choice', () => {
  const MDFC = { id: '40', name: 'Front // Back', scryfallId: 'sf-40' };
  const faceDeps = (moveCards = vi.fn()) => makeDeps({
    menu: handMenu('40'),
    handCards: [MDFC],
    cardMeta: () => ({ typeLine: 'Creature' }),
    castFaces: () => [{ name: 'Front', typeLine: 'Creature' }, { name: 'Back', typeLine: 'Land' }],
    moveCards,
  });
  const labels = (items: readonly CardMenuItem[]) => items.map((i) => ('label' in i ? i.label : ''));

  it('adds one play entry per face', () => {
    const popup = resolveHandOrZoneCardMenu(faceDeps())!;
    expect(labels(popup.items)).toEqual(expect.arrayContaining(['Play "Front"', 'Play "Back"']));
  });

  it('sends the chosen face as activeFace and routes by that face type', () => {
    const moveCards = vi.fn();
    const popup = resolveHandOrZoneCardMenu(faceDeps(moveCards))!;
    const back = popup.items.find((i) => 'label' in i && i.label === 'Play "Back"') as { onClick: () => void };
    back.onClick();
    expect(moveCards).toHaveBeenCalledWith(
      ZoneName.HAND,
      [expect.objectContaining({ id: 40, activeFace: 'Back' })],
      expect.objectContaining({ zone: ZoneName.TABLE }),
    );
  });

  it('routes by the face type even when cards.xml gives the front face a table row', () => {
    const moveCards = vi.fn();
    const popup = resolveHandOrZoneCardMenu(makeDeps({
      menu: handMenu('40'),
      handCards: [MDFC],
      cardMeta: () => ({ typeLine: 'Creature', tableRow: 2, pt: '3/3' }),
      castFaces: () => [{ name: 'Front', typeLine: 'Creature', pt: '3/3' }, { name: 'Back', typeLine: 'Instant' }],
      moveCards,
    }))!;
    const back = popup.items.find((i) => 'label' in i && i.label === 'Play "Back"') as { onClick: () => void };
    back.onClick();
    expect(moveCards).toHaveBeenCalledWith(
      ZoneName.HAND,
      [expect.objectContaining({ id: 40, activeFace: 'Back' })],
      expect.objectContaining({ zone: ZoneName.STACK }),
    );
    expect(moveCards.mock.calls[0][1][0]).not.toHaveProperty('pt');
  });

  it('plain play sends no activeFace', () => {
    expect(playCardMove(40, { typeLine: 'Creature' })).toEqual({
      card: 40,
      to: expect.objectContaining({ zone: ZoneName.TABLE }),
    });
  });
});

describe('Cast Face Down (Morph/Disguise)', () => {
  it('detects Morph, Disguise, and Megamorph lines in Oracle text without false positives', () => {
    expect(hasMorphOrDisguise({ text: 'Flying\nMorph {2}{W}{W} (You may cast this card face down...)' })).toBe(true);
    expect(hasMorphOrDisguise({ text: 'Morph—Pay 4 life.' })).toBe(true);
    expect(hasMorphOrDisguise({ text: 'Disguise {4}{B} (You may cast this card face down...)' })).toBe(true);
    expect(hasMorphOrDisguise({ text: 'Megamorph {1}{G}' })).toBe(true);
    expect(hasMorphOrDisguise({ text: 'Whenever a creature is turned face up, draw a card.' })).toBe(false);
    expect(hasMorphOrDisguise({ text: 'Polymorph this creature.' })).toBe(false);
    expect(hasMorphOrDisguise(undefined)).toBe(false);
  });

  it('adds Cast Face Down (Morph/Disguise) for Morph/Disguise cards in hand and moves them face down to stack', () => {
    const moveCards = vi.fn();
    const angel = card('50', 'Exalted Angel');
    const assailant = card('51', 'Alley Assailant');
    const deps = makeDeps({
      menu: handMenu('50'),
      handCards: [angel, assailant],
      handSelection: { zone: 'hand', ids: new Set(['50', '51']) },
      cardMeta: (name) => ({
        typeLine: 'Creature',
        text: name === 'Exalted Angel' ? 'Flying\nMorph {2}{W}{W}' : 'Disguise {4}{B}',
      }),
      moveCards,
    });
    const items = itemsOf(deps);
    click(items, 'Cast Face Down (Morph/Disguise)');
    expect(vi.mocked(moveCards).mock.calls).toEqual([
      [ZoneName.HAND, [{ id: 51, faceDown: true }], { zone: ZoneName.STACK, index: 'end' }],
      [ZoneName.HAND, [{ id: 50, faceDown: true }], { zone: ZoneName.STACK, index: 'end' }],
    ]);
    expect(deps.close).toHaveBeenCalledOnce();
  });

  it('keeps ordinary Play Face Down moving to the battlefield and omits Cast Face Down for non-Morph cards', () => {
    const moveCards = vi.fn();
    const items = itemsOf(makeDeps({
      menu: handMenu('11'),
      cardMeta: () => ({ typeLine: 'Creature — Bear', text: '' }),
      moveCards,
    }));
    expect(items.some((i) => 'label' in i && i.label === 'Cast Face Down (Morph/Disguise)')).toBe(false);
    click(items, 'Play Face Down');
    expect(moveCards).toHaveBeenCalledWith(
      ZoneName.HAND,
      [{ id: 11, faceDown: true }],
      { zone: ZoneName.TABLE, index: 'end', row: 0 },
    );
  });
});
