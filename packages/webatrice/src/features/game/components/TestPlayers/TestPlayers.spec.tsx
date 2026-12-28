import { create } from '@bufbuild/protobuf';
import { act, fireEvent, screen, within } from '@testing-library/react';
import { makeGameEntry, makePlayerEntry, makePlayerProperties, makeUser } from '@autotrice/data/testing';
import {
  Response_ResponseCode,
  ServerInfo_Prompt_Kind,
  ServerInfo_PromptSchema,
  ServerInfo_User_UserLevelFlag as Level,
} from '@autotrice/sockatrice/generated';

import { connectedWithRoomsState, createMockWebClient, makeStoreState, renderWithProviders } from '../../../../__test-utils__';
import GameLobby from '../../GameLobby';
import { buildSeatGameState } from '../../__test-utils__/seatFixtures';
import ServerPromptDialog from '../../dialogs/ServerPromptDialog/ServerPromptDialog';
import { GameIdProvider } from '../ui/GameIdContext';
import SeatSwitcher from './SeatSwitcher';

const ADMIN = Level.IsUser | Level.IsRegistered | Level.IsAdmin;
const USER = Level.IsUser | Level.IsRegistered;

type StoreState = ReturnType<typeof makeStoreState>;

// Seat 1 is the admin's own; seat 2 is a test player they control; seat 3 is another admin's test player.
function withSeats(state: StoreState, { supported, userLevel }: { supported: boolean; userLevel: number }) {
  state.server.info = { ...state.server.info, supportsTestPlayers: supported };
  state.server.user = makeUser({ name: 'Alice', userLevel });
  return state;
}

function lobbyState(options: { supported: boolean; userLevel: number; started?: boolean }) {
  const state = makeStoreState({
    ...connectedWithRoomsState,
    server: {
      ...connectedWithRoomsState.server,
      backendDecks: {
        root: {
          items: [
            { id: 11, name: 'Burn', file: {} },
            { id: 12, name: 'Elves', file: {} },
          ],
        },
      },
    } as StoreState['server'],
    games: {
      games: {
        1: makeGameEntry({
          hostId: 1,
          localPlayerId: 1,
          started: options.started ?? false,
          info: { ...makeGameEntry().info, maxPlayers: 4 },
          players: {
            1: makePlayerEntry({ properties: makePlayerProperties({ playerId: 1, userInfo: { name: 'Alice' } }) }),
            2: makePlayerEntry({
              properties: makePlayerProperties({
                playerId: 2, userInfo: { name: 'Bot' }, testPlayer: true, testPlayerControllerId: 1,
              }),
            }),
            3: makePlayerEntry({
              properties: makePlayerProperties({
                playerId: 3, userInfo: { name: 'Other bot' }, testPlayer: true, testPlayerControllerId: 4,
              }),
            }),
          },
          seatOrder: [1, 2, 3],
        }),
      },
    },
  });
  return withSeats(state, options);
}

function renderLobby(options: { supported: boolean; userLevel: number; started?: boolean }) {
  const webClient = createMockWebClient();
  renderWithProviders(<GameLobby gameId={1} />, { preloadedState: lobbyState(options), webClient: webClient as never });
  return webClient.request.game;
}

describe('test players in the lobby (Autotrice/autotrice#2325)', () => {
  it('stays hidden when the server does not offer test players', () => {
    renderLobby({ supported: false, userLevel: ADMIN });
    expect(screen.queryByTestId('test-players-panel')).toBeNull();
    expect(screen.queryByTestId('remove-test-player')).toBeNull();
  });

  it('stays hidden from a user who is not an admin', () => {
    renderLobby({ supported: true, userLevel: USER });
    expect(screen.queryByTestId('test-players-panel')).toBeNull();
    expect(screen.queryByTestId('remove-test-player')).toBeNull();
  });

  it('badges test players for everyone', () => {
    renderLobby({ supported: false, userLevel: USER });
    expect(screen.getAllByTestId('test-player-badge')).toHaveLength(2);
  });

  it('adds a test player with a deck from the admin\'s list and an optional name', () => {
    const game = renderLobby({ supported: true, userLevel: ADMIN });
    const panel = within(screen.getByTestId('test-players-panel'));
    const add = panel.getByRole('button', { name: 'TestPlayers.add' });
    expect(add).toBeDisabled();
    fireEvent.change(panel.getByRole('combobox'), { target: { value: '12' } });
    fireEvent.change(panel.getByRole('textbox'), { target: { value: ' Goblin ' } });
    fireEvent.click(add);
    expect(game.addTestPlayer).toHaveBeenCalledWith(1, { deckId: 12, name: 'Goblin' }, expect.any(Object));
  });

  it('leaves the name to the server when none is given, and shows a refusal', () => {
    const game = renderLobby({ supported: true, userLevel: ADMIN });
    const panel = within(screen.getByTestId('test-players-panel'));
    fireEvent.change(panel.getByRole('combobox'), { target: { value: '11' } });
    fireEvent.click(panel.getByRole('button', { name: 'TestPlayers.add' }));
    const [, params, callbacks] = vi.mocked(game.addTestPlayer).mock.calls[0];
    expect(params).toEqual({ deckId: 11, name: undefined });
    act(() => callbacks.onFailure(Response_ResponseCode.RespUsernameInvalid));
    expect(panel.getByRole('alert')).toHaveTextContent('TestPlayers.error.nameInvalid');
  });

  it('removes only the test players the admin controls, before the start', () => {
    const game = renderLobby({ supported: true, userLevel: ADMIN });
    const remove = screen.getAllByTestId('remove-test-player');
    expect(remove).toHaveLength(1);
    fireEvent.click(remove[0]);
    expect(game.removeTestPlayer).toHaveBeenCalledWith(1, 2, expect.any(Object));
  });
});

function seatState(options: { supported: boolean; userLevel: number; actingAs?: number }) {
  const state = buildSeatGameState({
    localPlayerId: 1,
    seats: [{ playerId: 1, name: 'Alice' }, { playerId: 2, name: 'Bot' }],
  });
  const game = state.games.games[1];
  game.players[2].properties.testPlayer = true;
  game.players[2].properties.testPlayerControllerId = 1;
  if (options.actingAs !== undefined) {
    game.ownPlayerId = 1;
    game.localPlayerId = options.actingAs;
  }
  return withSeats(state, options);
}

function renderSwitcher(options: { supported: boolean; userLevel: number; actingAs?: number }) {
  const webClient = createMockWebClient();
  renderWithProviders(<GameIdProvider value={1}><SeatSwitcher /></GameIdProvider>, {
    preloadedState: seatState(options), webClient: webClient as never,
  });
  return webClient.request.game;
}

describe('seat switcher (Autotrice/autotrice#2325)', () => {
  it('is hidden when the server does not offer test players or the user is not an admin', () => {
    renderSwitcher({ supported: false, userLevel: ADMIN });
    expect(screen.queryByTestId('seat-switcher')).toBeNull();
    renderSwitcher({ supported: true, userLevel: USER });
    expect(screen.queryByTestId('seat-switcher')).toBeNull();
  });

  it('switches the seat the admin acts as', () => {
    const game = renderSwitcher({ supported: true, userLevel: ADMIN });
    const select = screen.getByRole('combobox', { name: 'TestPlayers.actingAsLabel' });
    expect(select).toHaveValue('1');
    fireEvent.change(select, { target: { value: '2' } });
    expect(game.setActingPlayer).toHaveBeenCalledWith(1, 2);
  });

  it('shows the test player acted as, and switches back to the own seat', () => {
    const game = renderSwitcher({ supported: true, userLevel: ADMIN, actingAs: 2 });
    expect(screen.getByTestId('seat-switcher')).toHaveAttribute('data-acting-test-player', 'true');
    const select = screen.getByRole('combobox', { name: 'TestPlayers.actingAsLabel' });
    expect(select).toHaveValue('2');
    fireEvent.change(select, { target: { value: '1' } });
    expect(game.setActingPlayer).toHaveBeenCalledWith(1, undefined);
  });
});

describe('prompts for a test player (Autotrice/autotrice#2325)', () => {
  function renderPrompt(actingAs?: number) {
    const state = seatState({ supported: true, userLevel: ADMIN, actingAs });
    state.games.games[1].serverPrompt = {
      prompt: create(ServerInfo_PromptSchema, {
        promptId: 7,
        kind: ServerInfo_Prompt_Kind.CONFIRM,
        casterPlayerId: 1,
        responderPlayerId: 2,
        sourceCardName: 'Test Charm',
        options: [{ label: 'Yes' }, { label: 'No' }],
      }),
      timeReceived: Date.now(),
    };
    const webClient = createMockWebClient();
    renderWithProviders(<GameIdProvider value={1}><ServerPromptDialog /></GameIdProvider>, {
      preloadedState: state, webClient: webClient as never,
    });
    return webClient.request.game;
  }

  it('is labelled with the test player and answered as it from the own seat', () => {
    const game = renderPrompt();
    expect(screen.getByTestId('server-prompt-test-player')).toHaveTextContent('TestPlayers.answeringAs');
    fireEvent.click(screen.getByRole('button', { name: 'Yes' }));
    expect(game.promptResponse).toHaveBeenCalledWith(1, { promptId: 7, option: [0] }, undefined, 2);
  });

  it('is answered with the acting seat while acting as that test player', () => {
    const game = renderPrompt(2);
    fireEvent.click(screen.getByRole('button', { name: 'Yes' }));
    expect(game.promptResponse).toHaveBeenCalledWith(1, { promptId: 7, option: [0] });
  });
});

describe('own-seat prompts while acting as a test player (Autotrice/autotrice#2325)', () => {
  it('answers a prompt for the own seat as the own seat', () => {
    const state = seatState({ supported: true, userLevel: ADMIN, actingAs: 2 });
    state.games.games[1].serverPrompt = {
      prompt: create(ServerInfo_PromptSchema, {
        promptId: 8,
        kind: ServerInfo_Prompt_Kind.CONFIRM,
        casterPlayerId: 2,
        responderPlayerId: 1,
        options: [{ label: 'Yes' }, { label: 'No' }],
      }),
      timeReceived: Date.now(),
    };
    const webClient = createMockWebClient();
    renderWithProviders(<GameIdProvider value={1}><ServerPromptDialog /></GameIdProvider>, {
      preloadedState: state, webClient: webClient as never,
    });
    expect(screen.queryByTestId('server-prompt-test-player')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'No' }));
    expect(webClient.request.game.promptResponse).toHaveBeenCalledWith(1, { promptId: 8, option: [1] }, undefined, 1);
  });
});
