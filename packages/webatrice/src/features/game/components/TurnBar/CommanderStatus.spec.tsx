import { create } from '@bufbuild/protobuf';
import { fireEvent, screen } from '@testing-library/react';
import { games } from '@autotrice/data';
import { Command_SetDesignation_Designation, ServerInfo_PromptSchema } from '@autotrice/sockatrice/generated';

import { createMockWebClient, renderWithProviders } from '../../../../__test-utils__';
import { buildSeatGameState, type SeatGameSpec } from '../../__test-utils__/seatFixtures';
import { GameIdProvider } from '../ui/GameIdContext';
import CommanderStatus from './CommanderStatus';
import CommanderReturnBanner from './CommanderReturnBanner';

const SPEC: SeatGameSpec = {
  localPlayerId: 1,
  seats: [
    { playerId: 1, name: 'Alice' },
    { playerId: 2, name: 'Bob' },
  ],
};

function renderStatus(
  {
    commanderRules = true, automateCardEffects = false, started = true, localConceded = false,
    activePlayerId = 1, monarchId = 2, judge = false, stackTopPlayerId, pendingCasterId,
  }: {
    commanderRules?: boolean;
    automateCardEffects?: boolean;
    started?: boolean;
    localConceded?: boolean;
    activePlayerId?: number;
    monarchId?: number;
    judge?: boolean;
    stackTopPlayerId?: number;
    pendingCasterId?: number;
  } = {},
) {
  const preloadedState = buildSeatGameState({ ...SPEC, judge });
  const game = preloadedState.games.games[1];
  game.started = started;
  game.activePlayerId = activePlayerId;
  game.stackOrder = stackTopPlayerId == null ? [] : [{ playerId: stackTopPlayerId, cardId: 5 }];
  if (pendingCasterId != null) {
    const prompt = create(ServerInfo_PromptSchema, { casterPlayerId: pendingCasterId, responderPlayerId: 2 });
    game.serverPrompt = { prompt, timeReceived: 1 };
  }
  game.info.commanderRules = commanderRules;
  game.info.automateCardEffects = automateCardEffects;
  game.players[1].properties.conceded = localConceded;
  game.players[monarchId].properties.monarch = true;
  game.commanderReturns = [
    { zoneName: 'grave', cardId: 7, position: 0, cardName: 'Atraxa' },
    { zoneName: 'deck', cardId: 12, position: 3, cardName: 'Tymna' },
  ];
  const webClient = createMockWebClient();
  const utils = renderWithProviders(
    <GameIdProvider value={1}>
      <CommanderStatus />
      <CommanderReturnBanner />
    </GameIdProvider>,
    { preloadedState, webClient },
  );
  return { ...utils, game: webClient.request.game };
}

describe('CommanderStatus', () => {
  it('renders nothing when both commanderRules and automateCardEffects are off', () => {
    renderStatus({ commanderRules: false, automateCardEffects: false });
    expect(screen.queryByRole('group')).not.toBeInTheDocument();
    expect(screen.queryByTestId('commander-return')).not.toBeInTheDocument();
  });

  it('shows the monarch and lets the local player claim or clear it', () => {
    const { game } = renderStatus();
    expect(screen.getByTestId('commander-status-monarch')).toHaveTextContent('Bob');
    expect(screen.queryByTestId('commander-status-initiative')).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('commander-status-menu'));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Become monarch' }));
    expect(game.setDesignation).toHaveBeenCalledWith(1, {
      designation: Command_SetDesignation_Designation.MONARCH, playerId: 1,
    });
    fireEvent.click(screen.getByTestId('commander-status-menu'));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Clear monarch' }));
    expect(game.setDesignation).toHaveBeenCalledWith(1, {
      designation: Command_SetDesignation_Designation.MONARCH, playerId: -1,
    });
  });

  it('collapses claim and clear for every designation into one menu', () => {
    renderStatus();
    fireEvent.click(screen.getByTestId('commander-status-menu'));
    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual([
      'Become monarch',
      'Clear monarch',
      'Take initiative',
      'Get city\'s blessing',
    ]);
  });

  const menuNames = () => {
    fireEvent.click(screen.getByTestId('commander-status-menu'));
    return screen.getAllByRole('menuitem').map((item) => item.textContent);
  };

  it('offers no monarch or initiative change to a player who is neither active nor the holder', () => {
    renderStatus({ activePlayerId: 2 });
    expect(menuNames()).toEqual(['Get city\'s blessing']);
  });

  it('lets the holder clear off turn, but not claim what somebody else holds', () => {
    renderStatus({ activePlayerId: 2, monarchId: 1 });
    expect(menuNames()).toEqual(['Clear monarch', 'Get city\'s blessing']);
  });

  it('lets a player with the object on top of the stack claim off turn, but not clear', () => {
    renderStatus({ activePlayerId: 2, stackTopPlayerId: 1 });
    expect(menuNames()).toEqual(['Become monarch', 'Take initiative', 'Get city\'s blessing']);
  });

  it('offers the claim to the caster of an effect that is waiting on an answer', () => {
    renderStatus({ activePlayerId: 2, pendingCasterId: 1 });
    expect(menuNames()).toEqual(['Become monarch', 'Take initiative', 'Get city\'s blessing']);
  });

  it('lets a judge claim and clear off turn', () => {
    renderStatus({ activePlayerId: 2, judge: true });
    expect(menuNames()).toEqual(['Become monarch', 'Clear monarch', 'Take initiative', 'Get city\'s blessing']);
  });

  it('shows single and multi-player city\'s blessing chips and toggles only self', () => {
    const preloadedState = buildSeatGameState(SPEC);
    const g = preloadedState.games.games[1];
    g.started = true;
    g.info.commanderRules = false;
    g.info.automateCardEffects = true;
    g.players[1].properties.citysBlessing = true;
    g.players[2].properties.citysBlessing = true;
    const webClient = createMockWebClient();
    renderWithProviders(
      <GameIdProvider value={1}>
        <CommanderStatus />
      </GameIdProvider>,
      { preloadedState, webClient },
    );
    expect(screen.queryByTestId('commander-status-monarch')).not.toBeInTheDocument();
    const chip = screen.getByTestId('commander-status-blessing');
    expect(chip).toHaveTextContent('Alice +1');
    expect(chip).toHaveAttribute('title', 'City\'s blessing: Alice, Bob');

    fireEvent.click(screen.getByTestId('commander-status-menu'));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Clear city\'s blessing' }));
    expect(webClient.request.game.setDesignation).toHaveBeenCalledWith(1, {
      designation: Command_SetDesignation_Designation.CITYS_BLESSING, playerId: 1, clear: true,
    });
  });

  it('claims city\'s blessing when automateCardEffects is on', () => {
    const { game } = renderStatus({ commanderRules: false, automateCardEffects: true });
    expect(screen.queryByTestId('commander-status-blessing')).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('commander-status-menu'));
    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual([
      'Get city\'s blessing',
    ]);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Get city\'s blessing' }));
    expect(game.setDesignation).toHaveBeenCalledWith(1, {
      designation: Command_SetDesignation_Designation.CITYS_BLESSING, playerId: 1,
    });
  });

  it('hides claim, clear and return controls before game start or after local concede', () => {
    const { unmount } = renderStatus({ started: false });
    expect(screen.getByTestId('commander-status-monarch')).toBeInTheDocument();
    expect(screen.queryByTestId('commander-status-menu')).not.toBeInTheDocument();
    expect(screen.queryByTestId('commander-return')).not.toBeInTheDocument();
    unmount();

    renderStatus({ localConceded: true });
    expect(screen.queryByTestId('commander-status-menu')).not.toBeInTheDocument();
    expect(screen.queryByTestId('commander-return')).not.toBeInTheDocument();
  });

  it('returns a commander by card id, or by position from the library', () => {
    const { game } = renderStatus();
    const [fromGrave, fromDeck] = screen.getAllByTestId('commander-return');
    fireEvent.click(fromGrave);
    fireEvent.click(fromDeck);
    expect(vi.mocked(game.moveCard).mock.calls.map(([, params]) => params)).toEqual([
      expect.objectContaining({ startZone: 'grave', cardsToMove: { card: [{ cardId: 7 }] }, targetZone: 'command' }),
      expect.objectContaining({ startZone: 'deck', cardsToMove: { card: [{ cardId: 3 }] }, targetZone: 'command' }),
    ]);
  });

  it('dismisses an offer', () => {
    const { store } = renderStatus();
    const dismiss = screen.getAllByTestId('commander-return')[0].nextElementSibling as HTMLElement;
    fireEvent.click(dismiss);
    expect(games.Selectors.getCommanderReturns(store.getState(), 1).map((offer) => offer.cardName)).toEqual(['Tymna']);
  });

  it('disables a shuffled library return offer and explains why in its title', () => {
    const preloadedState = buildSeatGameState(SPEC);
    const game = preloadedState.games.games[1];
    game.started = true;
    game.info.commanderRules = true;
    game.commanderReturns = [{ zoneName: 'deck', cardId: 12, position: -1, cardName: 'Tymna' }];
    renderWithProviders(
      <GameIdProvider value={1}>
        <CommanderReturnBanner />
      </GameIdProvider>,
      { preloadedState, webClient: createMockWebClient() },
    );
    const button = screen.getByTestId('commander-return');
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute(
      'title',
      'Cannot return Tymna automatically after library shuffle — search your library to move it',
    );
  });
});
