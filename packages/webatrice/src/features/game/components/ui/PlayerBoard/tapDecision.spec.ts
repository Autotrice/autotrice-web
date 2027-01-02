// The tap decision matrix, with nothing rendered: the real radial sources' answers for every row, fed to the functions
// useTapDecision and useRadialTap act on. The activation mode is not an input of the decision; that every mode and
// entry point reaches it is pinned by tapDecision.unit.spec.tsx and tapDecision.guard.spec.tsx.
import type { TFunction } from 'i18next';

import { ZoneName } from '@autotrice/sockatrice';

import { ALTAR_TWO, PETAL, PINGER_TWO, ROWS, type Row } from '../../../__test-utils__/tapDecisionFixtures';
import type { LandManaContext } from '../SeatCard/manaIndicators';
import { metaWithoutPaidMana } from '../SeatCard/legacyManaFallback';
import { createRadialSourceRegistry, type RadialSource } from '../RadialMenu/activation/radialSources';
import { createManaRadialSource, UNDO_MANA_OPTION_ID } from '../RadialMenu/lands/manaRadialSource';
import { landManaRadialOptions } from '../RadialMenu/lands/landManaOptions';
import type { LandRadialMana } from '../RadialMenu/lands/useLandRadialMana';
import type { BattlefieldCardViewModel } from './playerBoard.types';
import { abilityAsksOnTap, abilityPopOutApplies, decideCardTap, decideTapRoute, type CardTap } from './tapDecision';
import type { SeatCardMeta } from './useSeatCardMetadata';

const t = ((key: string) => key) as unknown as TFunction;

function card(name: string, extra: Partial<BattlefieldCardViewModel> = {}): BattlefieldCardViewModel {
  return { id: '10', name, scryfallId: '', slot: { row: 2, col: 0 }, subSlot: 0, tapped: false, ...extra };
}

const REF = { playerId: 1, zone: ZoneName.TABLE, cardId: 10 };

/** The sources a seat with automated card effects registers for one card, without the hooks around them. */
function resolveFor(row: Row, subject: BattlefieldCardViewModel, undo = false) {
  const meta: SeatCardMeta = { typeLine: row.typeLine, text: row.text };
  const landManaContext: LandManaContext = {
    cardMetaByName: new Map([[row.name, meta]]), ownBattlefield: [subject], ownPlayerId: 1,
  };
  const landRadialMana = {
    step: (c: BattlefieldCardViewModel) => {
      const options = landManaRadialOptions(c, { canAct: true, landManaContext, paidManaApart: true, t });
      return options ? { options } : null;
    },
  } as unknown as LandRadialMana;
  const listsPaidMana = () => metaWithoutPaidMana(subject, meta, landManaContext) !== null;
  const abilities: RadialSource = {
    options: () => null,
    onCommit: () => undefined,
    deferred: {
      applies: () => abilityPopOutApplies(subject, meta, listsPaidMana),
      asksOnTap: () => abilityAsksOnTap(meta, listsPaidMana),
      loadingLabel: 'loading',
      load: async () => null,
      onCommit: () => undefined,
    },
  };
  const registry = createRadialSourceRegistry();
  registry.register(createManaRadialSource({
    cardFor: () => subject,
    landRadialMana,
    lastServerMana: undo ? { cardId: subject.id, cardName: subject.name } : null,
    undoServerMana: () => undefined,
    canUndo: true,
    t,
  }));
  registry.register(abilities);
  return registry.resolve(REF);
}

const EXPECTED: Record<string, { click: CardTap; request: CardTap }> = {
  'Hallowed Fountain': { click: 'menu', request: 'menu' },
  'Forest': { click: 'tap', request: 'tap' },
  'Any Storage': { click: 'menu', request: 'menu' },
  'Sol Ring': { click: 'tap', request: 'tap' },
  'Mystic Server': { click: 'tap', request: 'tap' },
  // A sacrifice mana ability is not on offer here: tapping the card asks nothing.
  'Ashnod\'s Altar': { click: 'tap', request: 'tap' },
  'Phyrexian Altar': { click: 'tap', request: 'tap' },
  'Prodigal Pyromancer': { click: 'menu', request: 'menu' },
  'Prodigal Sorcerer': { click: 'menu', request: 'menu' },
  'Utility Land': { click: 'menu', request: 'menu' },
  'Grizzly Bears': { click: 'tap', request: 'tap' },
  'Rugged Prairie': { click: 'menu', request: 'menu' },
  // Its only ability does not tap it: a click opens the pop-out, any other way of tapping taps.
  'Lotus Petal': { click: 'menu', request: 'tap' },
};

describe('decideCardTap: every row, by click and by any other way of tapping', () => {
  it.each([...ROWS, ALTAR_TWO, PINGER_TWO, PETAL])('$name', (row) => {
    const resolved = resolveFor(row, card(row.name));
    expect({
      click: decideCardTap(REF, resolved, 'click'),
      request: decideCardTap(REF, resolved, 'request'),
    }).toEqual(EXPECTED[row.name]);
  });

  it.each([
    ['White and Blue for a dual land', ROWS[0], ['White', 'Blue']],
    ['every colour for a storage land', ROWS[2], ['White', 'Blue', 'Black', 'Red', 'Green', 'Colorless']],
  ])('offers %s', (_, row, colors) => {
    const labels = resolveFor(row, card(row.name))!.options.map((option) => option.label);
    expect(labels).toHaveLength(colors.length);
  });

  it('opens the menu for a lone Undo by click, and taps an untapped card by any other way', () => {
    const resolved = resolveFor(ROWS[1], card('Forest'), true);
    expect(resolved!.options.map((option) => option.id)).toEqual([UNDO_MANA_OPTION_ID]);
    expect(decideCardTap(REF, resolved, 'click')).toBe('menu');
    expect(decideCardTap(REF, resolved, 'request')).toBe('tap');
  });

  it('takes a lone option without a menu, and does nothing when it is disabled', () => {
    const lone = (disabled: boolean) => ({
      source: { options: () => null, onCommit: () => undefined },
      options: [{ id: 'only', label: 'only', icon: null, disabled }],
      primaryCount: 1,
    });
    expect(decideCardTap(REF, lone(false), 'click')).toBe('commit');
    expect(decideCardTap(REF, lone(true), 'request')).toBe('inert');
  });
});

describe('decideTapRoute', () => {
  const one = card('Forest');
  const base = { menuTap: false, canAsk: true, cards: [one] };

  it('offers one untapped card to the radial layer', () => {
    expect(decideTapRoute(base)).toEqual({ kind: 'offer', card: one, cardId: 10 });
  });

  it.each([
    ['the menu taps it itself', { menuTap: true }, 'menuPick'],
    ['nobody may be asked', { canAsk: false }, 'direct'],
    ['several cards tap together', { cards: [one, card('Forest', { id: '11' })] }, 'direct'],
    ['no cards', { cards: [] }, 'direct'],
    ['the card is tapped', { cards: [card('Forest', { tapped: true })] }, 'direct'],
    ['the card is face down', { cards: [card('Forest', { faceDown: true })] }, 'direct'],
    ['the card has no number', { cards: [card('Forest', { id: 'x' })] }, 'direct'],
  ])('when %s', (_, change, kind) => {
    expect(decideTapRoute({ ...base, ...change }).kind).toBe(kind);
  });
});
