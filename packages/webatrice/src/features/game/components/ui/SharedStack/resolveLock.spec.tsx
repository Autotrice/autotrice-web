import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { combineReducers } from '@reduxjs/toolkit';
import { act, fireEvent, screen } from '@testing-library/react';
import { createStore, games } from '@autotrice/data';
import { ZoneName } from '@autotrice/sockatrice';
import { create } from '@bufbuild/protobuf';
import {
  Event_GameLogNotice_NoticeType,
  Event_GameStateChangedSchema,
  ServerInfo_PlayerSchema,
} from '@autotrice/sockatrice/generated';
import { makeCard } from '@autotrice/data/testing';

import { createMockWebClient, renderWithProviders } from '../../../../../__test-utils__';
import { rootReducerMap, useAppSelector, type RootState } from '../../../../../store';
import { buildSeatGameState, cardEl, chooseMenuPath, menuLabels, openMenus, type SeatGameSpec } from '../../../__test-utils__/seatFixtures';
import GameBoardCell from '../GameBoardCell/GameBoardCell';
import LandSearchBanner from '../PlayerBoard/LandSearchBanner';
import type { PlayerCounterCommands, PlayerZoneCommands } from '../PlayerBoard/playerBoard.types';
import { useLandSearch } from '../PlayerBoard/useLandSearch';
import SharedStackPanel from './SharedStackPanel';
import { isResolveLocked, RESOLVE_LOCK_MS, resolveLockMiddleware } from './resolveLock';

vi.mock('../../../../../services/cards/catalog/lookup', async () =>
  (await import('../../../__test-utils__/unknownCardCatalog')).unknownCardCatalog());

const { Actions } = games;
const trigger = (id: number, name: string, extra = {}) =>
  makeCard({ id, name, destroyOnZoneChange: true, annotation: 'Trigger: draw a card.', ...extra });
const FIRST = trigger(50, 'First');
const SECOND = trigger(51, 'Second');
const GROUP = trigger(52, 'Group', { offerCount: 3, annotation: 'Trigger: draw a card. x3' });

const TWO_PLAYERS: SeatGameSpec = {
  localPlayerId: 1,
  automateCardEffects: true,
  seats: [{ playerId: 1, name: 'Alex' }, { playerId: 2, name: 'Kess' }],
};

function buildStore(spec: SeatGameSpec) {
  const state = buildSeatGameState(spec);
  return createStore<RootState>({
    reducer: combineReducers(rootReducerMap),
    preloadedState: { ...state, games: { ...state.games, pings: {} } },
    additionalMiddleware: [resolveLockMiddleware],
  });
}

type TestStore = ReturnType<typeof buildStore>;

const arrive = (store: TestStore, card = FIRST, playerId = 1) => act(async () => {
  store.dispatch(Actions.cardInsertedIntoZone({ gameId: 1, playerId, zoneName: ZoneName.STACK, card }));
});
const leave = (store: TestStore, cardId = FIRST.id, playerId = 1) => act(async () => {
  store.dispatch(Actions.cardRemovedFromZone({ gameId: 1, playerId, zoneName: ZoneName.STACK, cardId }));
});
const wait = (ms: number) => act(async () => {
  await vi.advanceTimersByTimeAsync(ms);
});
const press = (el: HTMLElement) => act(async () => {
  fireEvent.click(el);
});

async function renderPanel(spec: SeatGameSpec = TWO_PLAYERS) {
  const store = buildStore(spec);
  const webClient = createMockWebClient();
  vi.mocked(webClient.request.game.queryValidTargets).mockImplementation(((
    _gameId: number, _params: unknown, onResponse: (resp: unknown) => void,
  ) => {
    onResponse({ status: 2 });
  }) as never);
  renderWithProviders(<SharedStackPanel />, {
    store,
    webClient,
    cardVisualState: { canActFor: (id) => id === spec.localPlayerId },
  });
  await act(async () => {});
  return { store, game: webClient.request.game };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.runAllTimers();
  vi.useRealTimers();
});

describe('the lock itself', () => {
  it('closes for one second when an object goes onto the stack', async () => {
    const store = buildStore(TWO_PLAYERS);
    expect(isResolveLocked(1)).toBe(false);
    await arrive(store);
    expect(isResolveLocked(1)).toBe(true);
    expect(isResolveLocked(2)).toBe(false);
    await wait(RESOLVE_LOCK_MS - 1);
    expect(isResolveLocked(1)).toBe(true);
    await wait(1);
    expect(isResolveLocked(1)).toBe(false);
  });

  it('starts again for a newer object, whoever put it there', async () => {
    const store = buildStore(TWO_PLAYERS);
    await arrive(store);
    await wait(RESOLVE_LOCK_MS - 100);
    await arrive(store, SECOND, 2);
    await wait(RESOLVE_LOCK_MS - 100);
    expect(isResolveLocked(1)).toBe(true);
    await wait(100);
    expect(isResolveLocked(1)).toBe(false);
  });

  it('stays open when the stack only shrinks or is put in another order', async () => {
    const store = buildStore({ ...TWO_PLAYERS, seats: [{ playerId: 1, stack: [FIRST, SECOND] }, { playerId: 2 }] });
    await act(async () => {
      store.dispatch(Actions.stackOrderChanged({
        gameId: 1, stackOrder: [{ playerId: 1, cardId: SECOND.id }, { playerId: 1, cardId: FIRST.id }],
      }));
    });
    expect(isResolveLocked(1)).toBe(false);
    await leave(store, FIRST.id);
    expect(isResolveLocked(1)).toBe(false);
  });

  it('opens as soon as the object that closed it has left', async () => {
    const store = buildStore({ ...TWO_PLAYERS, seats: [{ playerId: 1, stack: [FIRST] }, { playerId: 2 }] });
    await arrive(store, SECOND);
    await leave(store, SECOND.id);
    expect(isResolveLocked(1)).toBe(false);
  });

  it('is open after an undo put a spell back on the stack', async () => {
    const store = buildStore(TWO_PLAYERS);
    await arrive(store);
    await act(async () => {
      store.dispatch(Actions.gameLogNotice({
        gameId: 1, playerId: 1, noticeType: Event_GameLogNotice_NoticeType.RESOLVE_UNDONE, timeReceived: 0,
      }));
    });
    expect(isResolveLocked(1)).toBe(false);
  });

  it('is open after a reconnect, also when the snapshot has spells this client had not seen', async () => {
    const store = buildStore(TWO_PLAYERS);
    await arrive(store);
    const snapshot = create(Event_GameStateChangedSchema, {
      gameStarted: true,
      playerList: [
        create(ServerInfo_PlayerSchema, {
          properties: { playerId: 1, userInfo: { name: 'Alex' } },
          zoneList: [{ name: ZoneName.STACK, type: 1, cardCount: 2, cardList: [FIRST, SECOND] }],
        }),
        create(ServerInfo_PlayerSchema, { properties: { playerId: 2, userInfo: { name: 'Kess' } } }),
      ],
    });
    await act(async () => {
      store.dispatch(Actions.gameStateChanged({ gameId: 1, data: snapshot }));
    });
    expect(games.Selectors.getPlayers(store.getState(), 1)[1]?.zones[ZoneName.STACK]?.order).toEqual([FIRST.id, SECOND.id]);
    expect(isResolveLocked(1)).toBe(false);
  });

  it('leaves nothing locked when the game is left', async () => {
    const store = buildStore(TWO_PLAYERS);
    await arrive(store);
    await act(async () => {
      store.dispatch(Actions.gameLeft({ gameId: 1 }));
    });
    expect(isResolveLocked(1)).toBe(false);
  });

  it('never closes when nobody else is playing', async () => {
    const store = buildStore({ ...TWO_PLAYERS, seats: [{ playerId: 1 }] });
    await arrive(store);
    expect(isResolveLocked(1)).toBe(false);
  });
});

describe('every way to resolve waits for it', () => {
  it('the Resolve button, which keeps its place, name and focus while it is unavailable', async () => {
    const { store, game } = await renderPanel();
    await arrive(store);
    const button = screen.getByTestId('stack-resolve');
    button.focus();
    const label = button.textContent;
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button).toHaveAccessibleName('Resolve First');
    expect(button).toHaveAccessibleDescription(/opens in a moment/);
    await press(button);
    expect(game.resolveCard).not.toHaveBeenCalled();

    await wait(RESOLVE_LOCK_MS);
    expect(screen.getByTestId('stack-resolve')).toBe(button);
    expect(button).not.toHaveAttribute('aria-disabled');
    expect(button).toHaveFocus();
    expect(button.textContent).toBe(label);
    await press(button);
    expect(game.resolveCard).toHaveBeenCalledExactlyOnceWith(1, { cardId: FIRST.id, expectedOfferCount: 1 }, expect.anything());
  });

  it('a double-click on the card', async () => {
    const { store, game } = await renderPanel();
    await arrive(store);
    const doubleClick = () => act(async () => {
      fireEvent.doubleClick(cardEl(FIRST.id, 'stack'));
    });
    await doubleClick();
    expect(game.resolveCard).not.toHaveBeenCalled();
    await wait(RESOLVE_LOCK_MS);
    await doubleClick();
    expect(game.resolveCard).toHaveBeenCalledTimes(1);
  });

  it.each(['stack-group-resolve-n', 'stack-group-resolve-all'])('the group button %s', async (testId) => {
    const { store, game } = await renderPanel();
    await arrive(store, GROUP);
    expect(screen.getByTestId(testId)).toHaveAttribute('aria-disabled', 'true');
    await press(screen.getByTestId(testId));
    expect(game.resolveCard).not.toHaveBeenCalled();
    await wait(RESOLVE_LOCK_MS);
    await press(screen.getByTestId(testId));
    expect(game.resolveCard).toHaveBeenCalledTimes(1);
  });

  it('the list of simultaneous triggers', async () => {
    const { store, game } = await renderPanel();
    await arrive(store);
    await arrive(store, SECOND);
    const [row] = screen.getAllByTestId('stack-trigger-resolve');
    expect(row).toHaveAttribute('aria-disabled', 'true');
    await press(row);
    expect(game.resolveCard).not.toHaveBeenCalled();
    await wait(RESOLVE_LOCK_MS);
    await press(row);
    expect(game.resolveCard).toHaveBeenCalledTimes(1);
  });

  it('a permanent the client moves to the battlefield itself', async () => {
    const { store, game } = await renderPanel({ ...TWO_PLAYERS, automateCardEffects: false });
    await arrive(store, makeCard({ id: 60, name: 'Bear' }));
    await press(screen.getByTestId('stack-resolve'));
    expect(game.moveCard).not.toHaveBeenCalled();
    await wait(RESOLVE_LOCK_MS);
    await press(screen.getByTestId('stack-resolve'));
    expect(game.moveCard).toHaveBeenCalledTimes(1);
  });

  it('several resolves in a row are not slowed down', async () => {
    const { store, game } = await renderPanel({
      ...TWO_PLAYERS, seats: [{ playerId: 1, stack: [FIRST, SECOND] }, { playerId: 2 }],
    });
    await press(screen.getByTestId('stack-resolve'));
    await leave(store, SECOND.id);
    await press(screen.getByTestId('stack-resolve'));
    expect(vi.mocked(game.resolveCard).mock.calls.map(([, params]) => params.cardId)).toEqual([SECOND.id, FIRST.id]);
  });

  it('Resolve in the card menu', async () => {
    const store = buildStore(TWO_PLAYERS);
    const webClient = createMockWebClient();
    await arrive(store);
    renderWithProviders(
      <GameBoardCell
        cell={{ playerId: 1, isLocal: true, mirrored: false, canAct: true, showHand: true, row: 0, col: 0 }}
        totalPlayers={2}
      />,
      { store, webClient, gameDialogs: { seatCardMenu: { kind: 'stack', playerId: 1, cardId: String(FIRST.id), x: 0, y: 0 } } },
    );
    expect(menuLabels(openMenus()[0])[0]).toBe('Resolve (disabled)');
    await wait(RESOLVE_LOCK_MS);
    expect(menuLabels(openMenus()[0])[0]).toBe('Resolve');
    chooseMenuPath('Resolve');
    expect(webClient.request.game.resolveCard).toHaveBeenCalledTimes(1);
  });

  it('the library search a ramp spell resolves with', async () => {
    const dumpLibrary = vi.fn();
    const cultivate = { id: '70', name: 'Cultivate', scryfallId: '' };
    const args = {
      isSelf: true,
      hydrated: true,
      playerId: 1,
      gameId: 1,
      battlefieldCards: [],
      cardMetaByName: new Map([['Cultivate', {
        typeLine: 'Sorcery',
        text: 'Search your library for up to two basic land cards, reveal those cards, put one onto the battlefield '
          + 'tapped and the other into your hand, then shuffle.',
      }]]),
      counterCommands: {} as PlayerCounterCommands,
      zoneCommands: { dumpLibrary } as unknown as PlayerZoneCommands,
    };
    function Search() {
      const search = useLandSearch({ ...args, stackCards: useAppSelector(cardsOnMyStack) });
      return (
        <LandSearchBanner
          prompt={search.activePrompt}
          ownCards={[]}
          revealedLibraryCards={[]}
          cardMetaByName={args.cardMetaByName}
          onCrackFetchland={search.crackFetchland}
          onStartRamp={search.startRampFromStack}
          onConfirmSearch={search.confirmLandSearch}
          onFailToFind={search.failToFind}
          onDismiss={search.dismissPrompt}
        />
      );
    }
    const onStack = [cultivate];
    const none: typeof onStack = [];
    const cardsOnMyStack = (state: RootState) =>
      (games.Selectors.getPlayer(state, 1, 1)?.zones[ZoneName.STACK]?.order.length ? onStack : none);

    const store = buildStore({ ...TWO_PLAYERS, automateCardEffects: false });
    renderWithProviders(<Search />, { store });
    await arrive(store, makeCard({ id: 70, name: 'Cultivate' }));
    const button = screen.getByRole('button', { name: 'LandSearchBanner.searchLibrary' });
    expect(button).toHaveAttribute('aria-disabled', 'true');
    await press(button);
    expect(dumpLibrary).not.toHaveBeenCalled();
    await wait(RESOLVE_LOCK_MS);
    await press(button);
    expect(dumpLibrary).toHaveBeenCalledTimes(1);
  });

  it('no other file sends a resolve past it', () => {
    const allowed = [
      'components/ui/GameBoardCell/sendResolveOnce.ts', // asks the lock
      'components/ui/GameBoardCell/useCommanderCommands.ts', // "Merge offers": groups triggers, resolves nothing
    ];
    const root = path.resolve(__dirname, '../../..');
    const senders = readdirSync(root, { recursive: true, encoding: 'utf8' })
      .filter((file) => /\.tsx?$/.test(file) && !/\.spec\.tsx?$/.test(file))
      .filter((file) => /\bgame\.resolveCard\(/.test(readFileSync(path.join(root, file), 'utf8')))
      .map((file) => file.split(path.sep).join('/'));
    expect(senders.sort()).toEqual(allowed);
  });
});
