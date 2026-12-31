import { create } from '@bufbuild/protobuf';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { games } from '@autotrice/data';
import { ZoneName } from '@autotrice/sockatrice';
import { Event_CreateArrowSchema, ServerInfo_ArrowSchema } from '@autotrice/sockatrice/generated';
import { makeCard } from '@autotrice/data/testing';

import { createMockWebClient, renderWithProviders } from '../../../../../__test-utils__';
import { buildSeatGameState } from '../../../__test-utils__/seatFixtures';
import { useAutoTargetOnCast } from '../../../hooks/useAutoTargetOnCast';
import ActionRail from '../../ActionRail/ActionRail';
import { DecisionDockProvider } from '../../ActionRail/DecisionDock';
import { ClientStackResolverProvider } from '../ClientStackResolverContext';
import { usePendingTargetContext } from '../PendingTargetContext';
import { GameReadOnlyProvider } from '../GameReadOnlyContext';
import SharedStackPanel from './SharedStackPanel';

vi.mock('../../../../../services/cards/catalog/lookup', async () =>
  (await import('../../../__test-utils__/unknownCardCatalog')).unknownCardCatalog());

const ME = 1;
const targetOffers: HTMLElement[] = [];

const trigger = (id: number, name: string) =>
  makeCard({ id, name, destroyOnZoneChange: true, annotation: 'Trigger: deal 1 damage to any target.' });

const VALID_TARGET = {
  status: 0,
  legalCards: [{ playerId: 2, zone: ZoneName.TABLE, cardId: 20 }],
  unknownCards: [],
  legalPlayerIds: [],
  minTargets: 1,
  maxTargets: 1,
  promptText: 'Deal 1 damage to any target',
  targetZones: [ZoneName.TABLE],
  allowDuplicateTargets: false,
};

function addTargetElement(): HTMLElement {
  const el = document.createElement('div');
  el.setAttribute('data-card-id', '20');
  el.setAttribute('data-card-owner', '2');
  el.setAttribute('data-card-zone', ZoneName.TABLE);
  document.body.appendChild(el);
  targetOffers.push(el);
  return el;
}

function AutoTargetHarness() {
  const pendingTarget = usePendingTargetContext();
  useAutoTargetOnCast({ gameId: 1, pendingTarget, dragActive: false });
  return null;
}

function renderGame(response: object = VALID_TARGET) {
  const preloadedState = buildSeatGameState({
    localPlayerId: ME,
    automateCardEffects: true,
    seats: [{ playerId: ME, name: 'Alex' }, { playerId: 2, name: 'Kess' }],
  });
  const webClient = createMockWebClient();
  vi.mocked(webClient.request.game.queryValidTargets).mockImplementation(((
    _gameId: number, _params: unknown, onResponse: (resp: unknown) => void,
  ) => {
    onResponse(response);
  }) as never);
  const utils = renderWithProviders(
    <GameReadOnlyProvider value={false}>
      <ClientStackResolverProvider>
        <DecisionDockProvider>
          <AutoTargetHarness />
          <SharedStackPanel />
          <ActionRail />
        </DecisionDockProvider>
      </ClientStackResolverProvider>
    </GameReadOnlyProvider>,
    {
      preloadedState,
      webClient,
      cardVisualState: { canActFor: (id) => id === ME },
    },
  );
  return { ...utils, game: webClient.request.game };
}

function insertOffers(store: ReturnType<typeof renderGame>['store']) {
  act(() => {
    store.dispatch(games.Actions.cardInsertedIntoZone({
      gameId: 1, playerId: ME, zoneName: ZoneName.STACK, card: trigger(81, 'Trigger A'),
    }));
    store.dispatch(games.Actions.cardInsertedIntoZone({
      gameId: 1, playerId: ME, zoneName: ZoneName.STACK, card: trigger(82, 'Trigger B'),
    }));
  });
}

const resolveButton = (row: HTMLElement) =>
  row.querySelector('[data-testid="stack-trigger-resolve"]') as HTMLElement;

afterEach(() => {
  targetOffers.splice(0).forEach((el) => el.remove());
});

describe('trigger ordering before targeting', () => {
  it('waits for the player to order triggers instead of starting targeting, then targets the row chosen', async () => {
    const { store, game } = renderGame();
    insertOffers(store);
    await act(async () => {});

    // Two triggers waiting: no targeting pick has started, and the ordering list is shown.
    expect(screen.queryByTestId('target-pick-bar')).not.toBeInTheDocument();
    expect(game.queryValidTargets).not.toHaveBeenCalled();
    const rows = screen.getAllByTestId('stack-trigger-row');
    expect(rows).toHaveLength(2);

    // Choosing a trigger from the list starts targeting for that trigger, before it resolves.
    fireEvent.click(resolveButton(rows[0]));
    await waitFor(() => expect(screen.getByTestId('target-pick-bar')).toBeInTheDocument());
    expect(game.queryValidTargets).toHaveBeenCalledWith(
      1, { cardId: 81, zone: ZoneName.STACK }, expect.any(Function), expect.any(Function),
    );
    expect(game.resolveCard).not.toHaveBeenCalled();
  });

  it('Back cancels the current target choice, removes its arrows, and returns to the trigger ordering list', async () => {
    const { store, game } = renderGame({ ...VALID_TARGET, minTargets: 1, maxTargets: 2 });
    insertOffers(store);
    await act(async () => {});

    fireEvent.click(resolveButton(screen.getAllByTestId('stack-trigger-row')[0]));
    await waitFor(() => expect(screen.getByTestId('target-pick-bar')).toBeInTheDocument());

    fireEvent.click(addTargetElement());
    expect(game.createArrow).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('target-pick-bar')).toBeInTheDocument();
    // The server echoes the drawn arrow back; Back must delete it before cancelling the pick.
    act(() => {
      store.dispatch(games.Actions.arrowCreated({
        gameId: 1,
        playerId: ME,
        data: create(Event_CreateArrowSchema, {
          arrowInfo: create(ServerInfo_ArrowSchema, {
            id: 7, startPlayerId: ME, startZone: ZoneName.STACK, startCardId: 81,
            targetPlayerId: 2, targetZone: ZoneName.TABLE, targetCardId: 20,
          }),
        }),
      }));
    });

    const back = screen.getByTestId('target-pick-back-to-order');
    expect(screen.queryByTestId('target-pick-skip')).not.toBeInTheDocument();
    fireEvent.click(back);
    await waitFor(() => expect(screen.queryByTestId('target-pick-bar')).not.toBeInTheDocument());

    expect(game.deleteArrow).toHaveBeenCalledTimes(1);
    expect(game.resolveCard).not.toHaveBeenCalled();
    expect(screen.getAllByTestId('stack-trigger-row')).toHaveLength(2);
    expect(screen.getByTestId('stack-trigger-list')).toBeInTheDocument();
  });

  it('completing targets still resolves the chosen trigger', async () => {
    const { store, game } = renderGame();
    insertOffers(store);
    await act(async () => {});

    fireEvent.click(resolveButton(screen.getAllByTestId('stack-trigger-row')[0]));
    await waitFor(() => expect(screen.getByTestId('target-pick-bar')).toBeInTheDocument());

    fireEvent.click(addTargetElement());
    await waitFor(() => expect(game.resolveCard).toHaveBeenCalledWith(
      1, { cardId: 81, expectedOfferCount: 1 }, expect.anything(),
    ));
    expect(game.createArrow).toHaveBeenCalledWith(
      1,
      expect.objectContaining({
        startPlayerId: ME, startZone: ZoneName.STACK, startCardId: 81, targetPlayerId: 2, targetCardId: 20,
      }),
    );
    await waitFor(() => expect(screen.queryByTestId('target-pick-bar')).not.toBeInTheDocument());
  });

  it('resolves a trigger that already has its target without restarting the target pick', async () => {
    const { store, game } = renderGame();
    insertOffers(store);
    await act(async () => {});
    act(() => {
      store.dispatch(games.Actions.arrowCreated({
        gameId: 1,
        playerId: ME,
        data: create(Event_CreateArrowSchema, {
          arrowInfo: create(ServerInfo_ArrowSchema, {
            id: 7, startPlayerId: ME, startZone: ZoneName.STACK, startCardId: 81,
            targetPlayerId: 2, targetZone: ZoneName.TABLE, targetCardId: 20,
          }),
        }),
      }));
    });

    fireEvent.click(resolveButton(screen.getAllByTestId('stack-trigger-row')[0]));
    await waitFor(() => expect(game.resolveCard).toHaveBeenCalledWith(
      1, { cardId: 81, expectedOfferCount: 1 }, expect.anything(),
    ));
    expect(screen.queryByTestId('target-pick-bar')).not.toBeInTheDocument();
  });

  it('starts the target pick for an up-to trigger even when no target is required yet', async () => {
    const { store, game } = renderGame({ ...VALID_TARGET, minTargets: 0, maxTargets: 1 });
    insertOffers(store);
    await act(async () => {});

    fireEvent.click(resolveButton(screen.getAllByTestId('stack-trigger-row')[0]));
    await waitFor(() => expect(screen.getByTestId('target-pick-bar')).toBeInTheDocument());
    expect(game.queryValidTargets).toHaveBeenCalled();
    expect(game.resolveCard).not.toHaveBeenCalled();
  });

  it('drops a queued ordered resolve when an opponent puts a new object on the stack', async () => {
    const { store, game } = renderGame();
    insertOffers(store);
    await act(async () => {});

    fireEvent.click(resolveButton(screen.getAllByTestId('stack-trigger-row')[0]));
    await waitFor(() => expect(screen.getByTestId('target-pick-bar')).toBeInTheDocument());

    act(() => {
      store.dispatch(games.Actions.cardInsertedIntoZone({
        gameId: 1, playerId: 2, zoneName: ZoneName.STACK, card: trigger(90, 'Response'),
      }));
    });
    await act(async () => {});
    fireEvent.click(addTargetElement());
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 1200));
    });
    expect(game.resolveCard).not.toHaveBeenCalled();
  });
});
