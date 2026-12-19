import { screen, waitFor } from '@testing-library/react';
import { ZoneName } from '@cockatrice/sockatrice';
import { makeCard } from '@cockatrice/datatrice/testing';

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
