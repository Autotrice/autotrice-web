import { create } from '@bufbuild/protobuf';
import { combineReducers } from '@reduxjs/toolkit';
import { act, fireEvent, screen } from '@testing-library/react';
import { createStore, games } from '@autotrice/data';
import { ZoneName } from '@autotrice/sockatrice';
import { ServerInfo_PromptSchema } from '@autotrice/sockatrice/generated';
import { makeCard } from '@autotrice/data/testing';

import { createMockWebClient, renderWithProviders } from '../../../../../__test-utils__';
import { rootReducerMap, type RootState } from '../../../../../store';
import { buildSeatGameState, cardEl, chooseMenuPath, menuLabels, openMenus, type SeatGameSpec } from '../../../__test-utils__/seatFixtures';
import GameBoardCell from '../GameBoardCell/GameBoardCell';
import SharedStackPanel from './SharedStackPanel';
import { RESOLVE_LOCK_MS, resolveLockMiddleware } from './resolveLock';

vi.mock('../../../../../services/cards/catalog/lookup', async () =>
  (await import('../../../__test-utils__/unknownCardCatalog')).unknownCardCatalog());

const ME = 1;
const KESS = 2;
const trigger = (id: number, name: string, extra = {}) =>
  makeCard({
    id, name, destroyOnZoneChange: true, abilityToken: true, annotation: 'Trigger: that player sacrifices a permanent.', ...extra,
  });
const STAX = trigger(50, 'Smokestack');
const GROUP = trigger(51, 'Smokestack', { offerCount: 3, annotation: 'Trigger: that player sacrifices a permanent. x3' });

const QUESTION = games.Actions.serverPromptReceived({
  gameId: 1, prompt: create(ServerInfo_PromptSchema, { promptId: 7 }), timeReceived: 0,
});

type Ref = { playerId: number; cardId: number; resolverPlayerId?: number };
const about = (resolverPlayerId?: number, cardId = STAX.id): Ref[] =>
  [{ playerId: KESS, cardId, ...(resolverPlayerId != null ? { resolverPlayerId } : {}) }];

function build(stack = [STAX], stackOrder: Ref[] = about(ME), spec: Partial<SeatGameSpec> = {}) {
  const preloadedState = buildSeatGameState({
    localPlayerId: ME,
    automateCardEffects: true,
    seats: [{ playerId: ME, name: 'Alex' }, { playerId: KESS, name: 'Kess', stack }],
    ...spec,
  });
  preloadedState.games.games[1].stackOrder = stackOrder;
  const store = createStore<RootState>({
    reducer: combineReducers(rootReducerMap),
    preloadedState,
    additionalMiddleware: [resolveLockMiddleware],
  });
  return { store, webClient: createMockWebClient() };
}

async function renderPanel(...args: Parameters<typeof build>) {
  const { store, webClient } = build(...args);
  renderWithProviders(<SharedStackPanel />, { store, webClient, cardVisualState: { canActFor: (id) => id === ME } });
  await act(async () => {});
  return { store, game: webClient.request.game };
}

const press = (el: HTMLElement) => act(async () => {
  fireEvent.click(el);
});

describe('a trigger of another player that is about me', () => {
  it('offers Resolve, says whose trigger it is, and sends the controller and the count I see', async () => {
    const { game } = await renderPanel();
    const button = screen.getByTestId('stack-resolve');
    expect(button).toHaveTextContent('Resolve Kess\'s trigger');
    expect(button).toHaveAccessibleName('Resolve Kess\'s trigger: Smokestack');
    expect(button).toHaveAttribute('title', 'Resolve Kess\'s trigger: Smokestack');
    await press(button);
    expect(game.resolveCard).toHaveBeenCalledExactlyOnceWith(
      1, { cardId: STAX.id, playerId: KESS, expectedOfferCount: 1 }, expect.anything());
    expect(game.moveCard).not.toHaveBeenCalled();
  });

  it('works for a player with id 0', async () => {
    const { game } = await renderPanel([], [{ playerId: KESS, cardId: STAX.id, resolverPlayerId: 0 }], {
      localPlayerId: 0,
      seats: [{ playerId: 0, name: 'Alex' }, { playerId: KESS, name: 'Kess', stack: [STAX] }],
    });
    await press(screen.getByTestId('stack-resolve'));
    expect(game.resolveCard).toHaveBeenCalledTimes(1);
  });

  it('resolves one, some or all of a group, each with the count I see', async () => {
    const { game } = await renderPanel([GROUP], about(ME, GROUP.id));
    for (const id of ['stack-resolve', 'stack-group-resolve-n', 'stack-group-resolve-all']) {
      await press(screen.getByTestId(id));
    }
    const mine = { cardId: GROUP.id, playerId: KESS, expectedOfferCount: 3 };
    expect(vi.mocked(game.resolveCard).mock.calls.map(([, params]) => params))
      .toEqual([mine, { ...mine, count: 3 }, { ...mine, count: 0 }]);
  });

  it('resolves on a double-click', async () => {
    const { game } = await renderPanel();
    await act(async () => {
      fireEvent.doubleClick(cardEl(STAX.id, 'stack'));
    });
    expect(game.resolveCard).toHaveBeenCalledTimes(1);
  });

  it('goes away while the server names nobody, because something is above it, and comes back after', async () => {
    const top = trigger(60, 'Rhystic Study');
    const { store } = await renderPanel();
    expect(screen.getByTestId('stack-resolve')).toBeInTheDocument();
    await act(async () => {
      store.dispatch(games.Actions.cardInsertedIntoZone({ gameId: 1, playerId: KESS, zoneName: ZoneName.STACK, card: top }));
      store.dispatch(games.Actions.stackOrderChanged({ gameId: 1, stackOrder: [...about(), ...about(undefined, top.id)] }));
    });
    await press(cardEl(STAX.id, 'stack'));
    expect(screen.queryByTestId('stack-resolve')).not.toBeInTheDocument();
    await act(async () => {
      store.dispatch(games.Actions.cardRemovedFromZone({ gameId: 1, playerId: KESS, zoneName: ZoneName.STACK, cardId: top.id }));
      store.dispatch(games.Actions.stackOrderChanged({ gameId: 1, stackOrder: about(ME) }));
    });
    expect(screen.getByTestId('stack-resolve')).toHaveAccessibleName('Resolve Kess\'s trigger: Smokestack');
  });

  it('says why it can\'t be resolved while a question is open, and works once it is answered', async () => {
    const { store, game } = await renderPanel([GROUP], about(ME, GROUP.id));
    await act(async () => {
      store.dispatch(QUESTION);
    });
    const ids = ['stack-resolve', 'stack-group-resolve-n', 'stack-group-resolve-all'];
    for (const id of ids) {
      expect(screen.getByTestId(id)).toHaveAttribute('aria-disabled', 'true');
      await press(screen.getByTestId(id));
    }
    await act(async () => {
      fireEvent.doubleClick(cardEl(GROUP.id, 'stack'));
    });
    expect(screen.getByTestId('stack-resolve-question')).toHaveTextContent('A question has to be answered first');
    expect(game.resolveCard).not.toHaveBeenCalled();

    await act(async () => {
      store.dispatch(games.Actions.serverPromptClosed({ gameId: 1, promptId: 7 }));
    });
    expect(screen.queryByTestId('stack-resolve-question')).not.toBeInTheDocument();
    await press(screen.getByTestId('stack-resolve'));
    expect(game.resolveCard).toHaveBeenCalledTimes(1);
  });

  it('gives me nothing else of the controller\'s: no decline, no merge', async () => {
    await renderPanel([GROUP], about(ME, GROUP.id));
    expect(screen.queryByTestId('stack-decline')).not.toBeInTheDocument();
    expect(screen.queryByTestId('stack-group-merge')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Decline Smokestack' })).not.toBeInTheDocument();
  });

  it('shows why the server refused it', async () => {
    const { store } = build();
    const state = store.getState();
    const game = {
      ...state.games.games[1],
      resolveRefusals: { [games.resolveRefusalKey(2, STAX.id)]: { playerId: 2, cardName: 'Smokestack', reason: 'No' } },
    };
    const refused: RootState = { ...state, games: { ...state.games, games: { 1: game } } };
    renderWithProviders(<SharedStackPanel />, { preloadedState: refused, cardVisualState: { canActFor: (id) => id === ME } });
    await act(async () => {});
    expect(screen.getByTestId('stack-resolve-refused')).toHaveTextContent('No');
  });

  it.each([
    ['is about somebody else', about(3), {}],
    ['names nobody, as on an older server', about(), {}],
    ['is in a game without automated effects', about(ME), { automateCardEffects: false }],
  ])('offers nothing when the trigger %s', async (_name, order, spec) => {
    const { game } = await renderPanel([STAX], order, spec);
    expect(screen.queryByTestId('stack-resolve')).not.toBeInTheDocument();
    expect(screen.getByTestId('stack-waiting')).toHaveTextContent('Waiting on Kess');
    await act(async () => {
      fireEvent.doubleClick(cardEl(STAX.id, 'stack'));
    });
    expect(game.resolveCard).not.toHaveBeenCalled();
  });

  it('waits like every other Resolve after it goes onto the stack', async () => {
    vi.useFakeTimers();
    try {
      const { store, game } = await renderPanel([], []);
      await act(async () => {
        store.dispatch(games.Actions.cardInsertedIntoZone({ gameId: 1, playerId: KESS, zoneName: ZoneName.STACK, card: STAX }));
        store.dispatch(games.Actions.stackOrderChanged({ gameId: 1, stackOrder: about(ME) }));
      });
      const button = screen.getByTestId('stack-resolve');
      expect(button).toHaveAttribute('aria-disabled', 'true');
      await press(button);
      expect(game.resolveCard).not.toHaveBeenCalled();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(RESOLVE_LOCK_MS);
      });
      await press(button);
      expect(game.resolveCard).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('the card menu of another player\'s trigger', () => {
  const renderMenu = (order: Ref[], questionOpen = false) => {
    const { store, webClient } = build([STAX], order);
    if (questionOpen) {
      store.dispatch(QUESTION);
    }
    renderWithProviders(
      <GameBoardCell
        cell={{ playerId: KESS, isLocal: false, mirrored: false, canAct: false, showHand: false, row: 0, col: 0 }}
        totalPlayers={2}
      />,
      { store, webClient, gameDialogs: { seatCardMenu: { kind: 'stack', playerId: KESS, cardId: String(STAX.id), x: 0, y: 0 } } },
    );
    return webClient.request.game;
  };

  it('offers Resolve when it is about me', () => {
    const game = renderMenu(about(ME));
    expect(menuLabels(openMenus()[0])[0]).toBe('Resolve Kess\'s trigger');
    chooseMenuPath('Resolve Kess\'s trigger');
    expect(game.resolveCard).toHaveBeenCalledExactlyOnceWith(
      1, { cardId: STAX.id, playerId: KESS, expectedOfferCount: 1 }, expect.anything());
  });

  it('keeps it unavailable while a question is open', () => {
    renderMenu(about(ME), true);
    expect(menuLabels(openMenus()[0])[0]).toBe('Resolve Kess\'s trigger (disabled)');
  });

  it('does not otherwise', () => {
    renderMenu(about());
    expect(menuLabels(openMenus()[0]).join()).not.toMatch(/Resolve/);
  });
});

describe('my own trigger that is about an opponent', () => {
  it('is resolved as before, with the count I see, also while a question is open', async () => {
    const { store, game } = await renderPanel([], [{ playerId: ME, cardId: GROUP.id, resolverPlayerId: KESS }], {
      seats: [{ playerId: ME, name: 'Alex', stack: [GROUP] }, { playerId: KESS, name: 'Kess' }],
    });
    await act(async () => {
      store.dispatch(QUESTION);
    });
    const button = screen.getByTestId('stack-resolve');
    expect(button).toHaveAccessibleName('Resolve Smokestack');
    await press(button);
    expect(game.resolveCard).toHaveBeenCalledExactlyOnceWith(1, { cardId: GROUP.id, expectedOfferCount: 3 }, expect.anything());
  });
});
