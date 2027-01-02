import { ZoneName } from '@autotrice/sockatrice';
import { makeCard } from '@autotrice/data/testing';

import { act, waitFor } from '@testing-library/react';
import { createMockWebClient, renderWithProviders } from '../../../../../__test-utils__';
import { lookupCard } from '../../../../../services/cards/catalog/lookup';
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

const AUTOMATED_SPEC: SeatGameSpec = { ...SPEC, automateCardEffects: true };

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

const EMBALM = {
  index: 1,
  text: 'Embalm {3}{W}',
  cost: '3 W',
  isManaAbility: false,
  isCycling: false,
  zone: 'grave',
  abilityKey: 'G:1:2:AB',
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
  zone = ZoneName.GRAVE,
  cardId = '41',
  cardName = 'Opt',
  setupGame,
  mutateState,
}: {
  spec?: SeatGameSpec;
  playerId?: number;
  zone?: string;
  cardId?: string;
  cardName?: string;
  setupGame?: (game: ReturnType<typeof createMockWebClient>['request']['game']) => void;
  mutateState?: (state: ReturnType<typeof buildSeatGameState>) => void;
} = {}) {
  return renderSeatCell(spec, playerId, {
    gameDialogs: {
      seatCardMenu: {
        kind: 'pile',
        playerId,
        zone,
        cardId,
        cardName,
        x: 0,
        y: 0,
        viewCardIds: [cardId],
        columnCardIds: [cardId],
      },
    },
    setupGame,
    mutateState,
  });
}

const activateLabels = () => menuLabels(openMenus()[0]).filter((label) => label.startsWith('Activate:'));
const castLabels = () => menuLabels(openMenus()[0]).filter((label) => label.startsWith('Cast with'));

/** Let a resolved card-support query render (none of its abilities may produce an entry). */
const flushSupport = async () => {
  await act(async () => {});
};

const unknownCard = (name: string) => ({ found: false, source: 'unknown' as const, name, printings: [] });

/** A cast entry sends one plain move from the graveyard to the stack, never an activation. */
const expectSingleCastMoveToStack = (
  game: ReturnType<typeof createMockWebClient>['request']['game'],
  cardId: number,
) => {
  const moves = vi.mocked(game.moveCard).mock.calls.map(([, params]) => params);
  expect(moves).toEqual([
    expect.objectContaining({
      startZone: 'grave',
      targetZone: ZoneName.STACK,
      cardsToMove: { card: [{ cardId }] },
    }),
  ]);
  expect(moves[0]).not.toHaveProperty('payCost');
  expect(moves[0]).not.toHaveProperty('abilityIndex');
  expect(moves[0]).not.toHaveProperty('unearth');
};

/** Make the seat metadata lookup resolve @p text for every card name. */
const cardText = (text: string) => {
  vi.mocked(lookupCard).mockImplementation(async (name) => ({
    ...unknownCard(name),
    found: true,
    source: 'dexie',
    text,
  }));
};

afterEach(() => {
  vi.mocked(lookupCard).mockImplementation(async (name) => unknownCard(name));
});

describe('PileCardMenu', () => {
  it('offers the zone-view card menu: arrow, clone, select all / column', () => {
    renderMenu();
    expect(menuLabels(openMenus()[0])).toEqual(['Draw arrow...', 'Clone', 'Copy', 'Select All', 'Select Column']);
  });

  it('copies a changed card with its printed values only, and a face-down one namelessly', () => {
    const cards = [
      makeCard({ id: 42, name: 'Bear', providerId: 'art', pt: '9/9', annotation: 'note' }),
      makeCard({ id: 43, name: 'Hidden Morph', providerId: 'secret', faceDown: true }),
    ];
    const spec: SeatGameSpec = { localPlayerId: 1, seats: [{ playerId: 1, exile: cards }, { playerId: 2 }] };
    for (const [cardId, sent] of [
      ['42', { cardName: 'Bear', cardProviderId: 'art', pt: '', annotation: '' }],
      ['43', { cardName: '', cardProviderId: '', pt: '2/2', annotation: '', faceDown: true }],
    ] as const) {
      const { game, unmount } = renderMenu({ spec, zone: ZoneName.EXILE, cardId });
      chooseMenuPath('Copy');
      expect(game.createToken).toHaveBeenCalledExactlyOnceWith(1, expect.objectContaining(sent));
      unmount();
    }
  });

  it('clones the clicked card onto the own battlefield', () => {
    const { game } = renderMenu();
    chooseMenuPath('Clone');
    expect(vi.mocked(game.createToken).mock.calls.map(([, params]) => params.cardName)).toEqual(['Opt']);
  });

  it('clones a face-down exiled card as a nameless face-down 2/2, never the hidden card (#644)', () => {
    const spec: SeatGameSpec = {
      localPlayerId: 1,
      seats: [{ playerId: 1, exile: [makeCard({ id: 42, name: 'Hidden Morph', providerId: 'secret', faceDown: true })] }, { playerId: 2 }],
    };
    const { game } = renderMenu({ spec, zone: ZoneName.EXILE, cardId: '42', cardName: 'Hidden Morph' });
    chooseMenuPath('Clone');
    expect(game.createToken).toHaveBeenCalledExactlyOnceWith(1, expect.objectContaining({
      cardName: '', cardProviderId: '', pt: '2/2', faceDown: true,
    }));
    expect(JSON.stringify(vi.mocked(game.createToken).mock.calls)).not.toMatch(/Hidden Morph|secret/);
  });

  it('offers Unearth from the local player\'s own graveyard and sends zone grave, unearth and payCost', async () => {
    const { game } = renderMenu({
      spec: { ...SPEC, automateCardEffects: true },
      setupGame: (g) => {
        vi.mocked(g.queryCardSupport).mockResolvedValue(support([UNEARTH]) as never);
      },
    });

    await waitFor(() => expect(activateLabels()).toEqual(['Activate: Unearth {2}{B}']));
    expect(game.queryCardSupport).toHaveBeenCalledWith(1, { cardName: 'Opt' });

    chooseMenuPath('Activate: Unearth {2}{B}');
    expect(game.activateAbility).toHaveBeenCalledWith(
      1,
      { cardId: 41, abilityIndex: 0, zone: 'grave', unearth: true, payCost: true },
      expect.any(Function),
    );
  });

  it('offers another automated graveyard ability with its ability key and pays its cost', async () => {
    const { game } = renderMenu({
      spec: { ...SPEC, automateCardEffects: true },
      setupGame: (g) => {
        vi.mocked(g.queryCardSupport).mockResolvedValue(support([EMBALM]) as never);
      },
    });

    await waitFor(() => expect(activateLabels()).toEqual(['Activate: Embalm {3}{W}']));
    expect(game.queryCardSupport).toHaveBeenCalledTimes(1);
    expect(game.queryCardSupport).toHaveBeenCalledWith(1, { cardName: 'Opt' });

    chooseMenuPath('Activate: Embalm {3}{W}');
    expect(game.activateAbility).toHaveBeenCalledWith(
      1,
      { cardId: 41, abilityIndex: 1, zone: 'grave', payCost: true, abilityKey: 'G:1:2:AB' },
      expect.any(Function),
    );
  });

  it('offers an automated ability from the local player\'s own exile pile and sends zone exile', async () => {
    const spec: SeatGameSpec = {
      localPlayerId: 1,
      seats: [{ playerId: 1, exile: [makeCard({ id: 43, name: 'Opt' })] }, { playerId: 2 }],
    };
    const { game } = renderMenu({
      spec: { ...spec, automateCardEffects: true },
      zone: ZoneName.EXILE,
      cardId: '43',
      setupGame: (g) => {
        vi.mocked(g.queryCardSupport).mockResolvedValue(
          support([{ ...EMBALM, index: 2, text: 'Cast from exile', cost: '1 R', zone: 'exile', abilityKey: '' }]) as never,
        );
      },
    });

    await waitFor(() => expect(activateLabels()).toEqual(['Activate: Cast from exile']));
    expect(game.queryCardSupport).toHaveBeenCalledWith(1, { cardName: 'Opt' });

    chooseMenuPath('Activate: Cast from exile');
    expect(game.activateAbility).toHaveBeenCalledWith(
      1,
      { cardId: 43, abilityIndex: 2, zone: 'exile', payCost: true },
      expect.any(Function),
    );
  });

  it('sends no payCost for a zero-cost ability', async () => {
    const { game } = renderMenu({
      spec: { ...SPEC, automateCardEffects: true },
      setupGame: (g) => {
        vi.mocked(g.queryCardSupport).mockResolvedValue(
          support([{ ...EMBALM, index: 3, text: 'Free ability', cost: '', abilityKey: '' }]) as never,
        );
      },
    });

    await waitFor(() => expect(activateLabels()).toEqual(['Activate: Free ability']));
    chooseMenuPath('Activate: Free ability');
    expect(game.activateAbility).toHaveBeenCalledWith(
      1,
      { cardId: 41, abilityIndex: 3, zone: 'grave' },
      expect.any(Function),
    );
  });

  it('offers nothing for an X-cost ability (X stays with the battlefield prompt) and sends nothing', async () => {
    const { game } = renderMenu({
      spec: { ...SPEC, automateCardEffects: true },
      setupGame: (g) => {
        vi.mocked(g.queryCardSupport).mockResolvedValue(
          support([{
            ...EMBALM,
            index: 4,
            text: 'Pump X',
            cost: 'X G',
            hasXCost: true,
            costParts: [{
              kind: 'mana',
              amount: 0,
              amountIsX: true,
              manaShards: ['X', 'G'],
              selector: '',
              description: '',
              raw: 'X G',
              text: '{X}{G}',
            }],
            abilityKey: '',
          }]) as never,
        );
      },
    });

    await waitFor(() => expect(game.queryCardSupport).toHaveBeenCalled());
    await flushSupport();
    expect(activateLabels()).toEqual([]);
    expect(game.activateAbility).not.toHaveBeenCalled();
  });

  it('offers nothing for a non-automated ability and sends nothing', async () => {
    const { game } = renderMenu({
      spec: { ...SPEC, automateCardEffects: true },
      setupGame: (g) => {
        vi.mocked(g.queryCardSupport).mockResolvedValue(
          support([{ ...EMBALM, automated: false, reason: 'not automated yet' }]) as never,
        );
      },
    });

    await waitFor(() => expect(game.queryCardSupport).toHaveBeenCalled());
    await flushSupport();
    expect(activateLabels()).toEqual([]);
    expect(game.activateAbility).not.toHaveBeenCalled();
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
    expect(activateLabels()).toEqual([]);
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
    expect(activateLabels()).toEqual([]);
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

    expect(activateLabels()).toEqual([]);
    expect(webClient.request.game.queryCardSupport).not.toHaveBeenCalled();
  });

  it('offers nothing when automation is off', async () => {
    const { game } = renderMenu({
      setupGame: (g) => {
        vi.mocked(g.queryCardSupport).mockResolvedValue(support([UNEARTH]) as never);
      },
    });

    await Promise.resolve();
    expect(activateLabels()).toEqual([]);
    expect(game.queryCardSupport).not.toHaveBeenCalled();
  });

  it('offers Cast with Flashback on the local player\'s own graveyard card and moves it to the stack', async () => {
    cardText('Flashback {2}{R}');
    const { game } = renderMenu({ spec: AUTOMATED_SPEC, cardId: '40', cardName: 'Duress' });

    await waitFor(() => expect(castLabels()).toEqual(['Cast with Flashback']));
    chooseMenuPath('Cast with Flashback');

    expectSingleCastMoveToStack(game, 40);
  });

  it('offers Cast with Escape on an own graveyard card with Escape', async () => {
    cardText('Escape-Delirium {3}{B}');
    renderMenu({ spec: AUTOMATED_SPEC, cardId: '40', cardName: 'Duress' });

    await waitFor(() => expect(castLabels()).toEqual(['Cast with Escape']));
  });

  it('offers Cast with Harmonize on an own graveyard card and moves it to the stack', async () => {
    cardText('Harmonize {3}{G}');
    const { game } = renderMenu({ spec: AUTOMATED_SPEC, cardId: '40', cardName: 'Duress' });

    await waitFor(() => expect(castLabels()).toEqual(['Cast with Harmonize']));
    chooseMenuPath('Cast with Harmonize');

    expectSingleCastMoveToStack(game, 40);
  });

  it('offers Cast with Mayhem on an own graveyard card and moves it to the stack', async () => {
    cardText('Mayhem {1}{B}');
    const { game } = renderMenu({ spec: AUTOMATED_SPEC, cardId: '40', cardName: 'Duress' });

    await waitFor(() => expect(castLabels()).toEqual(['Cast with Mayhem']));
    chooseMenuPath('Cast with Mayhem');

    expectSingleCastMoveToStack(game, 40);
  });

  it('lists Harmonize and Mayhem in a stable order when a card has both', async () => {
    cardText('Mayhem {1}{B}\nHarmonize {3}{G}');
    renderMenu({ spec: AUTOMATED_SPEC, cardId: '40', cardName: 'Duress' });

    await waitFor(() => expect(castLabels()).toEqual(['Cast with Harmonize', 'Cast with Mayhem']));
  });

  it('offers no cast entry when automation is off', async () => {
    cardText('Harmonize {3}{G}');
    renderMenu({ cardId: '40', cardName: 'Duress' });

    await waitFor(() => expect(lookupCard).toHaveBeenCalledWith('Duress'));
    await flushSupport();
    expect(castLabels()).toEqual([]);
  });

  it('offers no cast entry for a card with neither Flashback nor Escape', async () => {
    renderMenu();

    await waitFor(() => expect(lookupCard).toHaveBeenCalledWith('Opt'));
    await flushSupport();
    expect(castLabels()).toEqual([]);
  });

  it('offers no cast entry on an opponent\'s graveyard card', async () => {
    const spec: SeatGameSpec = {
      localPlayerId: 1,
      seats: [
        { playerId: 1, grave: [makeCard({ id: 40, name: 'Duress' })] },
        { playerId: 2, grave: [makeCard({ id: 60, name: 'Opt' })] },
      ],
    };
    cardText('Flashback {2}{R}');
    renderMenu({ spec, playerId: 2, cardId: '60' });

    await waitFor(() => expect(lookupCard).toHaveBeenCalledWith('Opt'));
    await flushSupport();
    expect(castLabels()).toEqual([]);
  });

  it('offers no cast entry on a face-down graveyard card', async () => {
    const spec: SeatGameSpec = {
      localPlayerId: 1,
      seats: [{ playerId: 1, grave: [makeCard({ id: 42, name: 'Hidden', faceDown: true })] }],
    };
    cardText('Flashback {2}{R}');
    renderMenu({ spec, cardId: '42', cardName: 'Hidden' });

    await waitFor(() => expect(lookupCard).toHaveBeenCalledWith('Hidden'));
    await flushSupport();
    expect(castLabels()).toEqual([]);
  });

  it('offers no cast entry in read-only mode', async () => {
    cardText('Flashback {2}{R}');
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

    await waitFor(() => expect(lookupCard).toHaveBeenCalledWith('Opt'));
    await flushSupport();
    expect(castLabels()).toEqual([]);
  });

  it('offers no cast entry on an exile card', async () => {
    const spec: SeatGameSpec = {
      localPlayerId: 1,
      seats: [{ playerId: 1, exile: [makeCard({ id: 43, name: 'Opt' })] }, { playerId: 2 }],
    };
    cardText('Flashback {2}{R}');
    renderMenu({ spec: { ...spec, automateCardEffects: true }, zone: ZoneName.EXILE, cardId: '43' });

    await waitFor(() => expect(lookupCard).toHaveBeenCalledWith('Opt'));
    await flushSupport();
    expect(castLabels()).toEqual([]);
  });

  describe('casting a chosen face (autotrice#2585)', () => {
    const faceLabels = () => menuLabels(openMenus()[0]).filter((label) => label.startsWith('Play "'));
    const withFaceSupport = (state: ReturnType<typeof buildSeatGameState>) => {
      state.games.games[1].info.rulesCapabilities = 2n;
    };
    const adventure = () => vi.mocked(lookupCard).mockImplementation(async (name) => ({
      ...unknownCard(name),
      found: true,
      source: 'scryfall',
      layout: 'adventure',
      typeLine: 'Creature — Human Knight // Sorcery — Adventure',
      faces: [
        { name: 'Mosswood Dreadknight', typeLine: 'Creature — Human Knight' },
        { name: 'Dread Whispers', typeLine: 'Sorcery — Adventure' },
      ],
    }));

    it.each([
      ['on', AUTOMATED_SPEC],
      ['off', SPEC],
    ])('offers each face of an own graveyard card and sends the chosen one, automation %s', async (_label, spec) => {
      adventure();
      const { game } = renderMenu({ spec, mutateState: withFaceSupport });
      await waitFor(() => expect(faceLabels()).toEqual(['Play "Mosswood Dreadknight"', 'Play "Dread Whispers"']));
      chooseMenuPath('Play "Dread Whispers"');
      expect(vi.mocked(game.moveCard).mock.calls.map(([, params]) => params)).toEqual([
        expect.objectContaining({
          startZone: 'grave',
          targetZone: ZoneName.STACK,
          cardsToMove: { card: [{ cardId: 41, activeFace: 'Dread Whispers' }] },
        }),
      ]);
    });

    it('offers no faces when the server does not honor active_face', async () => {
      adventure();
      renderMenu({ spec: AUTOMATED_SPEC });
      await waitFor(() => expect(lookupCard).toHaveBeenCalledWith('Opt'));
      await flushSupport();
      expect(faceLabels()).toEqual([]);
    });
  });
});
