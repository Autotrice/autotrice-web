import { act, fireEvent, screen } from '@testing-library/react';
import { games } from '@cockatrice/datatrice';
import { makeCard } from '@cockatrice/datatrice/testing';
import { ZoneName } from '@cockatrice/sockatrice';
import type { ServerInfo_Card } from '@cockatrice/sockatrice/generated';

import { createMockWebClient, renderWithProviders } from '../../../../__test-utils__';
import { testI18n } from '../../../../__test-utils__/renderWithProviders';
import { buildSeatGameState } from '../../__test-utils__/seatFixtures';
import { GameReadOnlyProvider } from '../../components/ui/GameReadOnlyContext';
import OpeningHandDialog from './OpeningHandDialog';
import openingHandText from './OpeningHandDialog.i18n.json';

beforeAll(() => {
  testI18n.addResourceBundle('en-US', 'translation', openingHandText, true, true);
});

const HAND_NAMES = ['Forest', 'Shock', 'Opt', 'Ponder', 'Island', 'Mountain', 'Lightning Bolt'];
const HAND = HAND_NAMES.map((name, i) => makeCard({ id: 30 + i, name }));

interface FixtureOptions {
  hand?: ServerInfo_Card[];
  started?: boolean;
  spectator?: boolean;
  replay?: boolean;
  rollOff?: { rolls: { playerId: number; value: number }[]; winnerId?: number };
  turnNumber?: number;
}

function fixtureState({
  hand = HAND,
  started = true,
  spectator = false,
  replay,
  rollOff,
  turnNumber = 1,
}: FixtureOptions = {}) {
  const state = buildSeatGameState({
    localPlayerId: 1,
    seats: [
      { playerId: 1, name: 'Alice', hand },
      { playerId: 2, name: 'Bob', handCount: 7 },
    ],
    started,
    spectator,
  });
  const game = state.games!.games![1]!;
  if (replay) {
    game.replay = true;
  }
  if (rollOff) {
    game.rollOff = rollOff;
  }
  game.turnNumber = turnNumber;
  return state;
}

function renderDialog({ readOnly, ...fixture }: FixtureOptions & { readOnly?: boolean } = {}) {
  const webClient = createMockWebClient();
  const dialog = <OpeningHandDialog />;
  const utils = renderWithProviders(
    readOnly ? <GameReadOnlyProvider value>{dialog}</GameReadOnlyProvider> : dialog,
    { preloadedState: fixtureState(fixture), webClient },
  );
  return { ...utils, game: webClient.request.game };
}

describe('OpeningHandDialog', () => {
  it('shows the opening hand cards', () => {
    renderDialog();
    for (const name of HAND_NAMES) {
      expect(screen.getByText(name)).toBeInTheDocument();
    }
    expect(document.querySelectorAll('[data-opening-hand-card]')).toHaveLength(HAND_NAMES.length);
  });

  it('draws the initial hand from the draw view', () => {
    const { game } = renderDialog({ hand: [] });
    fireEvent.click(screen.getByRole('button', { name: 'Draw initial hand' }));
    expect(game.drawCards).toHaveBeenCalledWith(1, { number: 7 });
  });

  it('takes a free mulligan and waits for the hand to change', () => {
    const { game, store } = renderDialog();
    fireEvent.click(screen.getByRole('button', { name: 'Free mulligan' }));
    expect(game.mulligan).toHaveBeenCalledWith(1, { number: 7 });
    expect(screen.getByRole('button', { name: 'Free mulligan' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Keep hand' })).toBeDisabled();
    expect(screen.getByTestId('opening-hand-waiting')).toHaveTextContent('Waiting for the new hand…');

    act(() => {
      store.dispatch(games.Actions.cardInsertedIntoZone({
        gameId: 1,
        playerId: 1,
        zoneName: ZoneName.HAND,
        card: makeCard({ id: 99, name: 'New card' }),
      }));
    });

    expect(screen.queryByTestId('opening-hand-waiting')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Keep hand' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Free mulligan' })).toBeEnabled();
  });

  it('closes on Keep and stays closed on rerender', () => {
    const { rerender } = renderDialog();
    fireEvent.click(screen.getByRole('button', { name: 'Keep hand' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    rerender(<OpeningHandDialog />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('closes on Escape like Keep', () => {
    renderDialog();
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('waits for the roll-off to be dismissed', () => {
    const { store } = renderDialog({
      rollOff: { rolls: [{ playerId: 1, value: 12 }, { playerId: 2, value: 7 }], winnerId: 1 },
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    act(() => {
      store.dispatch(games.Actions.rollOffDismissed({ gameId: 1 }));
    });
    expect(screen.getByRole('dialog', { name: 'Opening hand' })).toBeInTheDocument();
  });

  it('renders nothing for a spectator', () => {
    renderDialog({ spectator: true });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('renders nothing in a replay', () => {
    renderDialog({ replay: true });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('renders nothing read-only', () => {
    renderDialog({ readOnly: true });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('renders nothing on turn 2', () => {
    renderDialog({ turnNumber: 2 });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
