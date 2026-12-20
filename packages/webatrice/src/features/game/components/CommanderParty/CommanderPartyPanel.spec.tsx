import { fireEvent, screen } from '@testing-library/react';
import { create } from '@bufbuild/protobuf';
import {
  Command_CommanderParty_PartyAction,
  ServerInfo_CommanderPartySchema,
} from '@autotrice/sockatrice/generated';

import { createMockWebClient, renderWithProviders } from '../../../../__test-utils__';
import { buildSeatGameState, type SeatGameSpec } from '../../__test-utils__/seatFixtures';
import { GameIdProvider } from '../ui/GameIdContext';
import CommanderPartyPanel from './CommanderPartyPanel';

const SPEC: SeatGameSpec = {
  localPlayerId: 1,
  seats: [
    { playerId: 1, name: 'Alice' },
    { playerId: 2, name: 'Bob' },
  ],
};

function renderPanel(withParty = true) {
  const preloadedState = buildSeatGameState(SPEC);
  const game = preloadedState.games.games[1];
  game.started = true;
  if (withParty) {
    game.commanderParty = create(ServerInfo_CommanderPartySchema, {
      rulesetId: 'blb',
      name: 'Commander Party: Bloomburrow',
      boardName: 'Season Wheel',
      positionLabel: 'Season',
      position: 0,
      spaces: [
        { spaceId: 'pyreswipe', name: 'Pyreswipe Hawk', text: 'Creatures can\'t attack.' },
        { spaceId: 'galewind', name: 'Galewind Moose', text: 'Distribute three +1/+1 counters.' },
      ],
      cards: [
        { cardId: 'bird', name: 'Bird', text: 'Bird benefit.' },
        { cardId: 'lizard', name: 'Lizard', text: 'Lizard benefit.' },
      ],
      counterDefs: [{ key: 'bank', label: 'Bank bounty' }],
      counters: [{ key: 'bank', value: 2 }],
      players: [{ playerId: 1 }, { playerId: 2 }],
    });
  }
  const webClient = createMockWebClient();
  const utils = renderWithProviders(
    <GameIdProvider value={1}>
      <CommanderPartyPanel />
    </GameIdProvider>,
    { preloadedState, webClient },
  );
  return { ...utils, game: webClient.request.game };
}

describe('CommanderPartyPanel', () => {
  it('renders nothing in a game without a party ruleset', () => {
    renderPanel(false);
    expect(screen.queryByText('Commander Party: Bloomburrow')).not.toBeInTheDocument();
  });

  it('offers the ruleset cards and sends the pick', () => {
    const { game } = renderPanel();
    expect(screen.getByText('Commander Party: Bloomburrow')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Bird/ }));
    expect(game.commanderParty).toHaveBeenCalledWith(1, {
      action: Command_CommanderParty_PartyAction.CHOOSE_CARD, cardId: 'bird',
    });
  });

  it('moves the shared board and adjusts shared counters', () => {
    const { game } = renderPanel();
    expect(screen.getAllByText('Pyreswipe Hawk').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'CommanderParty.board.next' }));
    expect(game.commanderParty).toHaveBeenCalledWith(1, {
      action: Command_CommanderParty_PartyAction.ADVANCE_POSITION, amount: 1, playerId: -1,
    });
    fireEvent.click(screen.getByRole('button', { name: 'CommanderParty.counter.plus' }));
    expect(game.commanderParty).toHaveBeenCalledWith(1, {
      action: Command_CommanderParty_PartyAction.SET_COUNTER, counterKey: 'bank', amount: 1,
    });
  });

  it('lists every seat even before anyone picked a card', () => {
    renderPanel();
    expect(screen.getByText('Alice')).toBeInTheDocument();
    expect(screen.getByText('Bob')).toBeInTheDocument();
  });
});
