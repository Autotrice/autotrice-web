import { screen, waitFor } from '@testing-library/react';
import { ZoneName } from '@autotrice/sockatrice';
import { Command_MoveCard_Intent } from '@autotrice/sockatrice/generated';
import { makeCard } from '@autotrice/data/testing';

import type { createMockWebClient } from '../../../../../__test-utils__';
import { lookupCard } from '../../../../../services/cards/catalog/lookup';
import { chooseMenuPath, menuLabels, openMenus, renderSeatCell, type SeatGameSpec } from '../../../__test-utils__/seatFixtures';

vi.mock('../../../../../services/cards/catalog/lookup', async () =>
  (await import('../../../__test-utils__/unknownCardCatalog')).unknownCardCatalog());

const RESURGENT_BELIEF = makeCard({ id: 10, name: 'Resurgent Belief' });
const EXALTED_ANGEL = makeCard({ id: 11, name: 'Exalted Angel' });
const BEAR = makeCard({ id: 12, name: 'Grizzly Bears' });

const SPEC: SeatGameSpec = {
  localPlayerId: 1,
  automateCardEffects: true,
  seats: [
    {
      playerId: 1,
      hand: [RESURGENT_BELIEF, EXALTED_ANGEL, BEAR],
    },
  ],
};

function renderHandMenu(
  cardId: number,
  {
    automate = true,
    setupGame,
  }: {
    automate?: boolean;
    setupGame?: (game: ReturnType<typeof createMockWebClient>['request']['game']) => void;
  } = {},
) {
  const closeSeatCardMenu = vi.fn();
  const utils = renderSeatCell({ ...SPEC, automateCardEffects: automate }, 1, {
    cardVisualState: { canActFor: (id) => id === 1 },
    gameDialogs: { seatCardMenu: { kind: 'hand', playerId: 1, cardId: String(cardId), x: 10, y: 10 }, closeSeatCardMenu },
    setupGame,
  });
  return { ...utils, closeSeatCardMenu };
}

describe('HandCardMenu — Morph/Disguise and Suspend (#217)', () => {
  beforeEach(() => {
    vi.mocked(lookupCard).mockImplementation(async (name: string) => {
      if (name === 'Exalted Angel') {
        return {
          found: true,
          source: 'scryfall',
          name,
          typeLine: 'Creature — Angel',
          manaCost: '{4}{W}{W}',
          power: '4',
          toughness: '5',
          text: 'Flying\nMorph {2}{W}{W}',
          printings: [],
        };
      }
      if (name === 'Resurgent Belief') {
        return {
          found: true,
          source: 'scryfall',
          name,
          typeLine: 'Sorcery',
          manaCost: '',
          cmc: 0,
          text: 'Suspend 2—{1}{W}\nReturn all enchantment cards from your graveyard to the battlefield.',
          printings: [],
        };
      }
      return { found: false, source: 'unknown', name, printings: [] };
    });
  });

  it('offers Cast Face Down (Morph/Disguise) for Morph cards in hand and moves face down to stack', async () => {
    const { game, closeSeatCardMenu } = renderHandMenu(EXALTED_ANGEL.id);
    await waitFor(() => expect(menuLabels(openMenus()[0])).toContain('Cast Face Down (Morph/Disguise)'));

    chooseMenuPath('Cast Face Down (Morph/Disguise)');
    expect(vi.mocked(game.moveCard).mock.calls[0][1]).toMatchObject({
      startZone: ZoneName.HAND,
      targetZone: ZoneName.STACK,
      cardsToMove: { card: [{ cardId: EXALTED_ANGEL.id, faceDown: true }] },
    });
    expect(closeSeatCardMenu).toHaveBeenCalled();
  });

  it('offers Suspend on no-mana-cost cards like Resurgent Belief (webatrice#217) and activates from hand', async () => {
    const suspendSupport = {
      status: 'automated',
      reasons: [],
      summary: '',
      faceNames: ['Resurgent Belief'],
      altCosts: [],
      abilities: [
        {
          index: 1,
          text: 'Suspend 2 (Exile this card from your hand with 2 time counters on it.)',
          cost: '1 W',
          isManaAbility: false,
          isCycling: false,
          zone: 'hand',
          automated: true,
          reason: '',
        },
      ],
    };
    const { game, closeSeatCardMenu } = renderHandMenu(RESURGENT_BELIEF.id, {
      setupGame: (g) => {
        vi.mocked(g.queryCardSupport).mockResolvedValue(suspendSupport as never);
      },
    });

    await waitFor(() => expect(menuLabels(openMenus()[0])).toContain('Suspend 2 ({1}{W})'));
    chooseMenuPath('Suspend 2 ({1}{W})');

    expect(game.activateAbility).toHaveBeenCalledWith(
      1,
      { cardId: RESURGENT_BELIEF.id, abilityIndex: 1, zone: 'hand', payCost: true },
      expect.any(Function),
    );
    expect(closeSeatCardMenu).toHaveBeenCalled();
  });

  it('shows a warning toast when a server lacks hand-ability support', async () => {
    const suspendSupport = {
      status: 'automated',
      reasons: [],
      summary: '',
      faceNames: ['Resurgent Belief'],
      altCosts: [],
      abilities: [
        {
          index: 1,
          text: 'Suspend 2 (Exile this card from your hand with 2 time counters on it.)',
          cost: '1 W',
          isManaAbility: false,
          isCycling: false,
          zone: 'hand',
          automated: true,
          reason: '',
        },
      ],
    };
    renderHandMenu(RESURGENT_BELIEF.id, {
      setupGame: (g) => {
        vi.mocked(g.queryCardSupport).mockResolvedValue(suspendSupport as never);
        vi.mocked(g.activateAbility).mockImplementation((_id, _params, onResult) => onResult({ status: 'unsupported' }));
      },
    });

    await waitFor(() => expect(menuLabels(openMenus()[0])).toContain('Suspend 2 ({1}{W})'));
    chooseMenuPath('Suspend 2 ({1}{W})');
    expect(await screen.findByText(/could not activate that ability/)).toBeTruthy();
  });

  it('hides Suspend when automation is off', async () => {
    const off = renderHandMenu(RESURGENT_BELIEF.id, { automate: false });
    await Promise.resolve();
    expect(off.game.queryCardSupport).not.toHaveBeenCalled();
    expect(menuLabels(openMenus()[0]).some((l) => l.startsWith('Suspend'))).toBe(false);
  });
});

describe('HandCardMenu — Foretell, Plot and the companion', () => {
  const TEXTS: Record<string, { typeLine: string; text: string }> = {
    'Behold the Multiverse': { typeLine: 'Instant', text: 'Scry 2, then draw two cards.\nForetell {1}{U}' },
    'Make Your Own Luck': { typeLine: 'Sorcery', text: 'Look at the top three cards of your library.\nPlot {3}{R}{G}' },
    'Lurrus of the Dream-Den': { typeLine: 'Legendary Creature — Cat', text: 'Companion — Each permanent is cheap.\nLifelink' },
    'Dream Devourer': {
      typeLine: 'Creature — Demon Cleric',
      text: 'Each nonland card in your hand without foretell has foretell. Its foretell cost is its mana cost reduced by {2}.',
    },
    'Grizzly Bears': { typeLine: 'Creature — Bear', text: '' },
  };
  const BEHOLD = makeCard({ id: 20, name: 'Behold the Multiverse' });
  const LUCK = makeCard({ id: 21, name: 'Make Your Own Luck' });
  const DEVOURER = makeCard({ id: 40, name: 'Dream Devourer', x: 0, y: 0 });
  const LURRUS = makeCard({ id: 3, name: 'Lurrus of the Dream-Den' });
  const SIDE_BEAR = makeCard({ id: 4, name: 'Grizzly Bears' });

  beforeEach(() => {
    vi.mocked(lookupCard).mockImplementation(async (name: string) => (
      TEXTS[name]
        ? { found: true, source: 'scryfall', name, manaCost: '{1}{G}', printings: [], ...TEXTS[name] }
        : { found: false, source: 'unknown', name, printings: [] }
    ));
  });

  function renderMenu(
    cardId: number,
    { table = [], automate = true, activePlayerId = 1, phase = 3, sideboard = false }: {
      table?: ReturnType<typeof makeCard>[];
      automate?: boolean;
      activePlayerId?: number;
      phase?: number;
      sideboard?: boolean;
    } = {},
  ) {
    const at = { playerId: 1, cardId: String(cardId), x: 10, y: 10 };
    const seatCardMenu = sideboard
      ? { ...at, kind: 'zoneView' as const, zone: ZoneName.SIDEBOARD, cardName: '', viewCardIds: ['3', '4'], columnCardIds: ['3', '4'] }
      : { ...at, kind: 'hand' as const };
    return renderSeatCell(
      {
        localPlayerId: 1,
        automateCardEffects: automate,
        activePlayerId,
        seats: [{ playerId: 1, hand: [BEHOLD, LUCK, BEAR], table, sideboardCount: 2 }, { playerId: 2 }],
      },
      1,
      {
        cardVisualState: { canActFor: (id) => id === 1 },
        gameDialogs: { seatCardMenu, closeSeatCardMenu: vi.fn() },
        mutateState: (state) => {
          state.games.games[1].activePhase = phase;
          state.games.games[1].players[1].zones[ZoneName.SIDEBOARD].revealedCards = [LURRUS, SIDE_BEAR];
        },
      },
    );
  }
  const labels = () => menuLabels(openMenus()[0]);

  it('foretells a card face down with the foretell intent', async () => {
    const { game } = renderMenu(BEHOLD.id);
    await waitFor(() => expect(labels()).toContain('Foretell'));
    expect(labels()).not.toContain('Plot');
    chooseMenuPath('Foretell');
    expect(vi.mocked(game.moveCard).mock.calls.map(([, params]) => params)).toEqual([expect.objectContaining({
      startZone: ZoneName.HAND,
      targetZone: ZoneName.EXILE,
      cardsToMove: { card: [{ cardId: BEHOLD.id, faceDown: true }] },
      intent: Command_MoveCard_Intent.FORETELL,
    })]);
  });

  it('plots a card face up with the plot intent', async () => {
    const { game } = renderMenu(LUCK.id);
    await waitFor(() => expect(labels()).toContain('Plot'));
    expect(labels()).not.toContain('Foretell');
    chooseMenuPath('Plot');
    expect(vi.mocked(game.moveCard).mock.calls[0][1]).toMatchObject({
      startZone: ZoneName.HAND,
      targetZone: ZoneName.EXILE,
      cardsToMove: { card: [{ cardId: LUCK.id }] },
      intent: Command_MoveCard_Intent.PLOT,
    });
  });

  it('offers a foretell that one of your permanents grants', async () => {
    renderMenu(BEAR.id, { table: [DEVOURER] });
    await waitFor(() => expect(labels()).toContain('Foretell'));
  });

  it('offers neither for a card without them, or in a game without automated card effects', async () => {
    const bear = renderMenu(BEAR.id);
    await waitFor(() => expect(labels()).toContain('Play'));
    expect(labels()).not.toContain('Foretell');
    expect(labels()).not.toContain('Plot');
    bear.unmount();

    renderMenu(BEHOLD.id, { automate: false });
    await waitFor(() => expect(lookupCard).toHaveBeenCalled());
    expect(labels()).not.toContain('Foretell');
  });

  it('shows the action but does nothing on another player\'s turn', async () => {
    const { game } = renderMenu(BEHOLD.id, { activePlayerId: 2 });
    await waitFor(() => expect(labels()).toContain('Foretell (disabled)'));
    chooseMenuPath('Foretell');
    expect(game.moveCard).not.toHaveBeenCalled();
  });

  it('takes the companion from the sideboard, and offers it for no other card', async () => {
    const { game, unmount } = renderMenu(LURRUS.id, { sideboard: true });
    await waitFor(() => expect(labels()).toContain('Put companion into hand'));
    chooseMenuPath('Put companion into hand');
    expect(vi.mocked(game.moveCard).mock.calls[0][1]).toMatchObject({
      startZone: ZoneName.SIDEBOARD,
      targetZone: ZoneName.HAND,
      cardsToMove: { card: [{ cardId: LURRUS.id }] },
      intent: Command_MoveCard_Intent.COMPANION,
    });
    unmount();

    renderMenu(SIDE_BEAR.id, { sideboard: true });
    await waitFor(() => expect(labels()).toContain('Play'));
    expect(labels()).not.toContain('Put companion into hand');
  });
});
