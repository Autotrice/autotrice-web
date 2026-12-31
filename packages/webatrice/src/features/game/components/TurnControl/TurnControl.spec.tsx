import { act, fireEvent, screen } from '@testing-library/react';
import { games } from '@autotrice/data';

import { useAppSelector } from '@app/store';

import { createMockWebClient, renderWithProviders } from '../../../../__test-utils__';
import { buildSeatGameState, renderSeatHook, type SeatGameSpec } from '../../__test-utils__/seatFixtures';
import { useGameAccess } from '../../hooks/useGameAccess';
import { useGameAffordances } from '../../hooks/useGameAffordances';
import { useHandSizeHoldGuard } from '../../hooks/useHandSizeHoldGuard';
import { useGameBoardLayout } from '../../hooks/useGameBoardLayout';
import MatchStatus from '../TurnBar/MatchStatus';
import TurnBar from '../TurnBar/TurnBar';
import { GameIdProvider } from '../ui/GameIdContext';
import HandSizeHoldDialog from '../ui/PlayerBoard/HandSizeHoldDialog';
import TurnControlBadge from './TurnControlBadge';

// Turn control (CR 722). Seat 1 is Alice, seat 2 is Bob; it is always Bob's or Alice's turn under the other's control.
const seats = [
  { playerId: 1, name: 'Alice', handCount: 1 },
  { playerId: 2, name: 'Bob', handCount: 1 },
];

/** Alice's client while Alice controls Bob's turn and acts as Bob. */
const controlling: SeatGameSpec = { localPlayerId: 2, seats, activePlayerId: 2 };
const asController = (state: ReturnType<typeof buildSeatGameState>) => {
  state.games.games[1].ownPlayerId = 1;
  state.games.games[1].players[2].properties.turnControllerId = 1;
};

/** Alice's client while Bob controls Alice's turn. */
const controlled: SeatGameSpec = { localPlayerId: 1, seats, activePlayerId: 1 };
const asControlled = (state: ReturnType<typeof buildSeatGameState>) => {
  state.games.games[1].players[1].properties.turnControllerId = 2;
};

function renderTurnBar(spec: SeatGameSpec, mutate: (state: ReturnType<typeof buildSeatGameState>) => void) {
  const preloadedState = buildSeatGameState(spec);
  mutate(preloadedState);
  const webClient = createMockWebClient();
  const utils = renderWithProviders(<GameIdProvider value={1}><TurnBar /></GameIdProvider>, {
    preloadedState, webClient: webClient as never,
  });
  return { ...utils, game: webClient.request.game };
}

describe('controlling another player\'s turn (CR 722)', () => {
  it('shows the controlled player\'s hand and not the own one', () => {
    const { result } = renderSeatHook(
      () => useGameBoardLayout(useAppSelector((state) => games.Selectors.getGame(state, 1))), controlling, asController,
    );
    const { bottomHand, cells } = result();
    expect(bottomHand).toEqual({ playerId: 2, canAct: true });
    expect(cells.find((cell) => cell.playerId === 1)).toMatchObject({ showHand: false, isLocal: false });
  });

  it('can use the controlled player\'s phase and pass buttons', () => {
    const { game } = renderTurnBar(controlling, asController);
    expect(screen.getByTestId('next-phase-button')).toBeEnabled();
    fireEvent.click(screen.getByTestId('pass-turn-button'));
    expect(game.nextTurn).toHaveBeenCalled();
  });

  it('says whose turn it controls, and can step back to the own seat and return', () => {
    const { game } = renderTurnBar(controlling, asController);
    expect(screen.getByTestId('turn-control-status')).toHaveTextContent('TurnControl.controlling');
    fireEvent.click(screen.getByRole('button', { name: 'TurnControl.actAsSelf' }));
    expect(game.setActingPlayer).toHaveBeenCalledWith(1, undefined);
  });

  it('offers to return to the controlled seat while acting as itself', () => {
    const { game } = renderTurnBar({ ...controlled, activePlayerId: 2, rulesCapabilities: 2n }, (state) => {
      state.games.games[1].players[2].properties.turnControllerId = 1;
    });
    // The turn is passed as the controlled player, not from the own seat (#877).
    expect(screen.getByTestId('pass-turn-button')).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'TurnControl.actAsControlled' }));
    expect(game.setActingPlayer).toHaveBeenCalledWith(1, 2);
  });
});

describe('having a turn controlled (CR 722)', () => {
  it('says who controls it and disables the phase and pass buttons', () => {
    const { game } = renderTurnBar(controlled, asControlled);
    expect(screen.getByTestId('turn-control-status')).toHaveTextContent('TurnControl.controlledBy');
    expect(screen.getByTestId('next-phase-button')).toBeDisabled();
    expect(screen.getByTestId('pass-turn-button')).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(screen.getByTestId('pass-turn-button'));
    expect(game.nextTurn).not.toHaveBeenCalled();
  });

  it('cannot act on any seat, but can still concede', () => {
    const { result } = renderSeatHook(
      () => ({ access: useGameAccess(1, 1), affordances: useGameAffordances(1) }),
      controlled,
      asControlled,
    );
    expect(result().access.canAct).toBe(false);
    expect(result().affordances).toMatchObject({
      canPassTurn: false, canReverseTurn: false, canAdvancePhase: false, canRoll: false, canConcede: true,
    });
  });

  it('can act again once the controller is gone (turn end, concede or leave)', () => {
    const { store } = renderTurnBar(controlled, asControlled);
    const entry = store.getState().games.games[1];
    const properties = { ...entry.players[1].properties };
    delete (properties as { turnControllerId?: number }).turnControllerId;
    act(() => {
      store.dispatch(games.Actions.gamePlayersReplaced({
        gameId: 1,
        players: { ...entry.players, 1: { ...entry.players[1], properties } },
        order: [1, 2],
      }));
    });
    expect(screen.queryByTestId('turn-control-status')).toBeNull();
    expect(screen.getByTestId('pass-turn-button')).not.toHaveAttribute('aria-disabled');
  });
});

describe('what stays the user\'s own choice (CR 722.5)', () => {
  function renderMatch(spec: SeatGameSpec, mutate: (state: ReturnType<typeof buildSeatGameState>) => void) {
    const preloadedState = buildSeatGameState(spec);
    mutate(preloadedState);
    preloadedState.games.games[1].started = true;
    preloadedState.games.games[1].info.prereleaseEventId = 9;
    renderWithProviders(<GameIdProvider value={1}><MatchStatus /></GameIdProvider>, {
      preloadedState, webClient: createMockWebClient() as never,
    });
  }

  it('offers no draw from the controlled seat', () => {
    renderMatch(controlling, asController);
    expect(screen.queryByRole('button', { name: 'MatchStatus.offerDraw' })).toBeNull();
  });

  it('offers no draw to a controlled player', () => {
    renderMatch(controlled, asControlled);
    expect(screen.queryByRole('button', { name: 'MatchStatus.offerDraw' })).toBeNull();
  });

  it('marks only the controlled player where players are listed', () => {
    const state = buildSeatGameState(controlled);
    asControlled(state);
    const { players } = state.games.games[1];
    renderWithProviders(
      <>
        <TurnControlBadge properties={players[1].properties} />
        <TurnControlBadge properties={players[2].properties} />
      </>,
    );
    expect(screen.getAllByTestId('turn-control-badge')).toHaveLength(1);
  });
});

describe('the hand size hold of a controlled turn', () => {
  function PassButton({ onPass }: { onPass: (blocked: boolean) => void }) {
    const blocked = useHandSizeHoldGuard(1);
    return <button type="button" onClick={() => onPass(blocked())}>pass</button>;
  }

  function renderHold(spec: SeatGameSpec, mutate: (state: ReturnType<typeof buildSeatGameState>) => void, held: number) {
    const preloadedState = buildSeatGameState(spec);
    mutate(preloadedState);
    const game = preloadedState.games.games[1];
    game.started = true;
    game.players[held].zones.hand.cardCount = 9;
    game.handSizeAlert = { playerId: held, count: 9, limit: 7, timeReceived: 1000 };
    const webClient = createMockWebClient();
    const onPass = vi.fn();
    renderWithProviders(
      <GameIdProvider value={1}>
        <HandSizeHoldDialog />
        <PassButton onPass={onPass} />
      </GameIdProvider>,
      { preloadedState, webClient: webClient as never },
    );
    return { game: webClient.request.game, onPass };
  }

  it('lets the controller keep the controlled player\'s hand', () => {
    const { game } = renderHold(controlling, asController, 2);
    fireEvent.click(screen.getByTestId('hand-size-hold-keep'));
    expect(game.keepHandSize).toHaveBeenCalledWith(1, expect.anything());
  });

  it('brings the minimised pop-up back when the controller tries to pass', () => {
    const { onPass } = renderHold(controlling, asController, 2);
    fireEvent.click(screen.getByRole('button', { name: 'MinimisablePopup.viewBoard' }));
    fireEvent.click(screen.getByRole('button', { name: 'pass' }));
    expect(onPass).toHaveBeenCalledWith(true);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('asks the controlled player nothing', () => {
    renderHold(controlled, asControlled, 1);
    expect(screen.queryByTestId('hand-size-hold-dialog')).toBeNull();
  });
});
