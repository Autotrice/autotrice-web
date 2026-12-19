import { ZoneName } from '@cockatrice/sockatrice';
import { makeCard } from '@cockatrice/datatrice/testing';

import { waitFor } from '@testing-library/react';
import { createMockWebClient, renderWithProviders } from '../../../../../__test-utils__';
import GameBoardCell from '../../ui/GameBoardCell/GameBoardCell';
import { GameReadOnlyProvider } from '../../ui/GameReadOnlyContext';
import {
  buildSeatGameState,
  chooseMenuPath,
  menuLabels,
  openMenus,
  renderSeatCell,
  type SeatGameSpec,
} from '../../../__test-utils__/seatFixtures';

vi.mock('../../../../../services/cards/catalog/lookup', async () =>
  (await import('../../../__test-utils__/unknownCardCatalog')).unknownCardCatalog());

const SPEC: SeatGameSpec = {
  localPlayerId: 1,
  seats: [{ playerId: 1, grave: [makeCard({ id: 40, name: 'Duress' }), makeCard({ id: 41, name: 'Opt' })] }, { playerId: 2 }],
};

const UNEARTH = {
  index: 0,
  text: 'Unearth {2}{B}',
  cost: '2 B',
  isManaAbility: false,
  isCycling: false,
  zone: 'grave',
  abilityKey: '',
  automated: true,
  reason: '',
};

const support = (abilities: object[]) => ({
  status: 'automated',
  reasons: [],
  summary: '',
  faceNames: ['Opt'],
  abilities,
  altCosts: [],
});

function renderMenu({
  spec = SPEC,
  playerId = 1,
  cardId = '41',
  cardName = 'Opt',
  setupGame,
}: {
  spec?: SeatGameSpec;
  playerId?: number;
  cardId?: string;
  cardName?: string;
  setupGame?: (game: ReturnType<typeof createMockWebClient>['request']['game']) => void;
} = {}) {
  return renderSeatCell(spec, playerId, {
    gameDialogs: {
      seatCardMenu: {
        kind: 'pile',
        playerId,
        zone: ZoneName.GRAVE,
        cardId,
        cardName,
        x: 0,
        y: 0,
        viewCardIds: [cardId],
        columnCardIds: [cardId],
      },
    },
    setupGame,
  });
}

const unearthLabels = () => menuLabels(openMenus()[0]).filter((label) => label.startsWith('Activate:'));

describe('PileCardMenu', () => {
  it('offers the zone-view card menu: arrow, clone, select all / column', () => {
    renderMenu();
    expect(menuLabels(openMenus()[0])).toEqual(['Draw arrow...', 'Clone', 'Select All', 'Select Column']);
  });

  it('clones the clicked card onto the own battlefield', () => {
    const { game } = renderMenu();
    chooseMenuPath('Clone');
    expect(vi.mocked(game.createToken).mock.calls.map(([, params]) => params.cardName)).toEqual(['Opt']);
  });

  it('offers Unearth from the local player\'s own graveyard and sends zone grave, unearth and payCost', async () => {
    const { game } = renderMenu({
      spec: { ...SPEC, automateCardEffects: true },
      setupGame: (g) => {
        vi.mocked(g.queryCardSupport).mockResolvedValue(support([UNEARTH]) as never);
      },
    });

    await waitFor(() => expect(unearthLabels()).toEqual(['Activate: Unearth {2}{B}']));
    expect(game.queryCardSupport).toHaveBeenCalledWith(1, { cardName: 'Opt' });

    chooseMenuPath('Activate: Unearth {2}{B}');
    expect(game.activateAbility).toHaveBeenCalledWith(
      1,
      { cardId: 41, abilityIndex: 0, zone: 'grave', unearth: true, payCost: true },
      expect.any(Function),
    );
  });

  it('offers nothing on an opponent\'s pile', async () => {
    const spec: SeatGameSpec = {
      localPlayerId: 1,
      seats: [
        { playerId: 1, grave: [makeCard({ id: 40, name: 'Duress' })] },
        { playerId: 2, grave: [makeCard({ id: 60, name: 'Opt' })] },
      ],
    };
    const { game } = renderMenu({
      spec: { ...spec, automateCardEffects: true },
      playerId: 2,
      cardId: '60',
      setupGame: (g) => {
        vi.mocked(g.queryCardSupport).mockResolvedValue(support([UNEARTH]) as never);
      },
    });

    await Promise.resolve();
    expect(unearthLabels()).toEqual([]);
    expect(game.queryCardSupport).not.toHaveBeenCalled();
  });

  it('offers nothing on a face-down graveyard card', async () => {
    const spec: SeatGameSpec = {
      localPlayerId: 1,
      seats: [{ playerId: 1, grave: [makeCard({ id: 42, name: 'Hidden', faceDown: true })] }],
    };
    const { game } = renderMenu({
      spec: { ...spec, automateCardEffects: true },
      cardId: '42',
      cardName: 'Hidden',
      setupGame: (g) => {
        vi.mocked(g.queryCardSupport).mockResolvedValue(support([UNEARTH]) as never);
      },
    });

    await Promise.resolve();
    expect(unearthLabels()).toEqual([]);
    expect(game.queryCardSupport).not.toHaveBeenCalled();
  });

  it('offers nothing in read-only mode', () => {
    const webClient = createMockWebClient();
    renderWithProviders(
      <GameReadOnlyProvider value>
        <GameBoardCell
          cell={{ playerId: 1, isLocal: true, mirrored: false, canAct: true, showHand: true, row: 0, col: 0 }}
          totalPlayers={2}
        />
      </GameReadOnlyProvider>,
      {
        preloadedState: buildSeatGameState({ ...SPEC, automateCardEffects: true }),
        webClient,
        gameDialogs: {
          seatCardMenu: {
            kind: 'pile',
            playerId: 1,
            zone: ZoneName.GRAVE,
            cardId: '41',
            cardName: 'Opt',
            x: 0,
            y: 0,
            viewCardIds: ['41'],
            columnCardIds: ['41'],
          },
        },
      },
    );

    expect(unearthLabels()).toEqual([]);
    expect(webClient.request.game.queryCardSupport).not.toHaveBeenCalled();
  });

  it('offers nothing when automation is off', async () => {
    const { game } = renderMenu({
      setupGame: (g) => {
        vi.mocked(g.queryCardSupport).mockResolvedValue(support([UNEARTH]) as never);
      },
    });

    await Promise.resolve();
    expect(unearthLabels()).toEqual([]);
    expect(game.queryCardSupport).not.toHaveBeenCalled();
  });
});
