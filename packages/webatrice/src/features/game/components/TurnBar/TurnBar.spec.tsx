import { act, fireEvent, screen } from '@testing-library/react';
import { clone, create } from '@bufbuild/protobuf';
import { Phase, games } from '@autotrice/data';
import {
  ServerInfo_PlayerPropertiesSchema,
  ServerInfo_PlayStateSchema,
  ServerInfo_PromptSchema,
  type ServerInfo_Card,
  type ServerInfo_PlayState,
} from '@autotrice/sockatrice/generated';
import { makeCard } from '@autotrice/data/testing';

import { createMockWebClient, renderWithProviders } from '../../../../__test-utils__';
import { buildSeatGameState } from '../../__test-utils__/seatFixtures';
import { GameReadOnlyProvider } from '../ui/GameReadOnlyContext';
import TurnBar from './TurnBar';

function makePlayState(landsPlayed: number, maxLandPlays?: number): ServerInfo_PlayState {
  return create(ServerInfo_PlayStateSchema, {
    landsPlayed,
    ...(maxLandPlays === undefined ? {} : { maxLandPlays }),
  });
}

function renderTurnBar({
  activePlayerId = 1,
  activePhase = Phase.FirstMain,
  extraPhases = [] as number[],
  turnNumber,
  playState,
  promptResponderId,
  stack,
  readOnly = false,
}: {
  activePlayerId?: number;
  activePhase?: Phase;
  extraPhases?: number[];
  turnNumber?: number;
  playState?: ServerInfo_PlayState;
  /** Set a pending server prompt answered by this player. */
  promptResponderId?: number;
  /** Cards on the first seat's stack. */
  stack?: ServerInfo_Card[];
  readOnly?: boolean;
} = {}) {
  const preloadedState = buildSeatGameState({
    localPlayerId: 1,
    activePlayerId,
    seats: [{ playerId: 1, name: 'Alice', stack }, { playerId: 2, name: 'Bob' }],
  });
  const game = preloadedState.games!.games![1]!;
  preloadedState.games!.pings = { 1: {} };
  game.activePhase = activePhase;
  game.turnNumber = turnNumber;
  if (extraPhases.length > 0) {
    game.extraPhases = extraPhases;
  }
  if (playState !== undefined) {
    game.players![activePlayerId]!.properties.playState = playState;
  }
  if (promptResponderId !== undefined) {
    game.serverPrompt = {
      prompt: create(ServerInfo_PromptSchema, {
        promptId: 7,
        casterPlayerId: 1,
        responderPlayerId: promptResponderId,
      }),
      timeReceived: Date.now(),
    };
  }
  const webClient = createMockWebClient();
  const utils = renderWithProviders(
    readOnly ? (
      <GameReadOnlyProvider value>
        <TurnBar />
      </GameReadOnlyProvider>
    ) : (
      <TurnBar />
    ),
    { preloadedState, webClient },
  );
  return { ...utils, game: webClient.request.game };
}

describe('TurnBar Next phase button', () => {
  it('advances to the next phase when clicked on the local player turn', () => {
    const { game } = renderTurnBar({ activePlayerId: 1, activePhase: Phase.FirstMain });
    const nextBtn = screen.getByTestId('next-phase-button');
    expect(nextBtn).toBeEnabled();
    fireEvent.click(nextBtn);
    expect(game.setActivePhase).toHaveBeenCalledWith(1, { phase: Phase.BeginCombat }, expect.anything());
  });

  it('notes queued extra phases in its tooltip and disables when another player holds priority', () => {
    renderTurnBar({ activePlayerId: 1, activePhase: Phase.FirstMain, extraPhases: [Phase.BeginCombat] });
    expect(screen.getByTestId('next-phase-button')).toHaveAttribute(
      'title',
      'Advance to the next phase (1 extra phase queued)',
    );

    renderTurnBar({ activePlayerId: 2, activePhase: Phase.FirstMain });
    const buttons = screen.getAllByTestId('next-phase-button');
    expect(buttons[buttons.length - 1]).toBeDisabled();
  });
});

describe('TurnBar turn counter', () => {
  it('shows the turn number once the server sends one', () => {
    renderTurnBar({ turnNumber: 5 });
    expect(screen.getByTestId('turn-number')).toHaveTextContent('Turn 5');
  });

  it('shows nothing from a server that does not count turns', () => {
    renderTurnBar();
    expect(screen.queryByTestId('turn-number')).toBeNull();
  });
});

describe('TurnBar land plays', () => {
  it('shows the active player land drops with none used', () => {
    renderTurnBar({ activePlayerId: 1, playState: makePlayState(0, 1) });
    const chip = screen.getByTestId('land-plays');
    expect(chip).toHaveTextContent('Lands 0/1');
    expect(chip).not.toHaveAttribute('data-exhausted');
  });

  it('marks the chip exhausted when every land drop is used', () => {
    renderTurnBar({ activePlayerId: 1, playState: makePlayState(1, 1) });
    const chip = screen.getByTestId('land-plays');
    expect(chip).toHaveTextContent('Lands 1/1');
    expect(chip).toHaveAttribute('data-exhausted', 'true');
  });

  it('shows an unlimited allowance without exhausting it', () => {
    renderTurnBar({ activePlayerId: 1, playState: makePlayState(2, -1) });
    const chip = screen.getByTestId('land-plays');
    expect(chip).toHaveTextContent('Lands 2/∞');
    expect(chip).not.toHaveAttribute('data-exhausted');
  });

  it('renders nothing when the server sends no land allowance', () => {
    renderTurnBar({ activePlayerId: 1, playState: makePlayState(2) });
    expect(screen.queryByTestId('land-plays')).toBeNull();
  });

  it('renders nothing without a play state', () => {
    renderTurnBar({ activePlayerId: 1 });
    expect(screen.queryByTestId('land-plays')).toBeNull();
  });

  it('reads the active seat play state, not the local seat one', () => {
    renderTurnBar({ activePlayerId: 2, playState: makePlayState(2, 3) });
    expect(screen.getByTestId('land-plays')).toHaveTextContent('Lands 2/3');
  });

  it('updates when the server raises the land count', () => {
    const { store } = renderTurnBar({ activePlayerId: 1, playState: makePlayState(0, 1) });
    expect(screen.getByTestId('land-plays')).toHaveTextContent('Lands 0/1');

    const player = store.getState().games.games![1]!.players![1]!;
    const properties = clone(ServerInfo_PlayerPropertiesSchema, player.properties);
    properties.playState = makePlayState(1, 1);
    act(() => {
      store.dispatch(games.Actions.playerPropertiesChanged({ gameId: 1, playerId: 1, properties }));
    });

    expect(screen.getByTestId('land-plays')).toHaveTextContent('Lands 1/1');
  });
});

describe('TurnBar waiting-on chip', () => {
  it('names the player who has to answer a prompt', () => {
    renderTurnBar({ promptResponderId: 2 });
    const chip = screen.getByTestId('waiting-on');
    expect(chip).toHaveTextContent('Waiting on Bob to answer a prompt');
    expect(chip).toHaveAttribute('data-waiting-kind', 'prompt');
    expect(chip).toHaveAttribute('data-local', 'false');
  });

  it('says you when the local player has to answer', () => {
    renderTurnBar({ promptResponderId: 1 });
    const chip = screen.getByTestId('waiting-on');
    expect(chip).toHaveTextContent('Waiting on you to answer a prompt');
    expect(chip).toHaveAttribute('data-local', 'true');
  });

  it('names the active player while the stack waits for priority', () => {
    renderTurnBar({ activePlayerId: 2, stack: [makeCard({ id: 50, name: 'Shock' })] });
    const chip = screen.getByTestId('waiting-on');
    expect(chip).toHaveTextContent('Waiting on Bob for priority');
    expect(chip).toHaveAttribute('data-waiting-kind', 'priority');
    expect(chip).toHaveAttribute('data-local', 'false');
  });

  it('says you when the local player holds priority', () => {
    renderTurnBar({ activePlayerId: 1, stack: [makeCard({ id: 50, name: 'Shock' })] });
    expect(screen.getByTestId('waiting-on')).toHaveTextContent('Waiting on you for priority');
  });

  it('disappears in a read-only game', () => {
    renderTurnBar({ promptResponderId: 2, readOnly: true });
    expect(screen.queryByTestId('waiting-on')).toBeNull();
  });
});
