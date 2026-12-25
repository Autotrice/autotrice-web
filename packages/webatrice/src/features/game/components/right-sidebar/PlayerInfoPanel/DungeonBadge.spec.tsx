import { fireEvent, screen } from '@testing-library/react';
import { create } from '@bufbuild/protobuf';
import {
  ServerInfo_CardCounterSchema,
  ServerInfo_CardSchema,
  ServerInfo_Zone_ZoneType,
} from '@autotrice/sockatrice/generated';

import { renderSeatCell, type SeatGameSpec } from '../../../__test-utils__/seatFixtures';

vi.mock('../../../../../services/cards/catalog/lookup', async () =>
  (await import('../../../__test-utils__/unknownCardCatalog')).unknownCardCatalog());

const SPEC: SeatGameSpec = {
  localPlayerId: 1,
  seats: [
    { playerId: 1, name: 'Alice', life: 40 },
    { playerId: 2, name: 'Bob', life: 40 },
  ],
};

function renderSeat(seatId: number, { initiative = false, room = null }: { initiative?: boolean; room?: number | null } = {}) {
  return renderSeatCell(SPEC, seatId, {
    mutateState: (state) => {
      const game = state.games.games[1];
      game.info.commanderRules = true;
      const player = game.players[seatId];
      player.properties.initiative = initiative;
      const cards = room != null
        ? [create(ServerInfo_CardSchema, {
          id: 500 + seatId,
          name: 'Undercity',
          providerId: '',
          counterList: [create(ServerInfo_CardCounterSchema, { id: 1, counterType: 'room', value: room })],
        })]
        : [];
      player.zones.command = {
        name: 'command',
        type: ServerInfo_Zone_ZoneType.PublicZone,
        withCoords: false,
        cardCount: cards.length,
        order: cards.map((c) => c.id),
        byId: Object.fromEntries(cards.map((c) => [c.id, c])),
        alwaysRevealTopCard: false,
        alwaysLookAtTopCard: false,
      };
    },
  });
}

describe('DungeonBadge', () => {
  it('renders nothing without the initiative or a dungeon', () => {
    renderSeat(1);
    expect(screen.queryByTestId('seat-initiative-badge')).not.toBeInTheDocument();
    expect(screen.queryByTestId('seat-dungeon-badge')).not.toBeInTheDocument();
  });

  it('opens the dungeon pop-out on click and closes it on a second click', () => {
    renderSeat(1, { initiative: true, room: 5 });
    const badge = screen.getByTestId('seat-initiative-badge');
    expect(badge).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByTestId('dungeon-popout')).not.toBeInTheDocument();

    fireEvent.click(badge);
    expect(screen.getByTestId('dungeon-popout')).toBeInTheDocument();
    expect(badge).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByTestId('undercity-current-5')).toBeInTheDocument();

    fireEvent.click(badge);
    expect(screen.queryByTestId('dungeon-popout')).not.toBeInTheDocument();
  });

  it('closes on Escape and returns focus to the badge', () => {
    renderSeat(1, { initiative: true, room: 5 });
    const badge = screen.getByTestId('seat-initiative-badge');
    fireEvent.click(badge);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('dungeon-popout')).not.toBeInTheDocument();
    expect(badge).toHaveFocus();
  });

  it('closes from the close button', () => {
    renderSeat(1, { initiative: true, room: 5 });
    fireEvent.click(screen.getByTestId('seat-initiative-badge'));
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByTestId('dungeon-popout')).not.toBeInTheDocument();
  });

  it('shows a muted dungeon badge, not the compass, for a player in a dungeon without the initiative', () => {
    renderSeat(2, { room: 3 });
    expect(screen.queryByTestId('seat-initiative-badge')).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('seat-dungeon-badge'));
    expect(screen.getByTestId('dungeon-popout')).toBeInTheDocument();
  });

  it('explains an initiative holder who has not entered a room yet', () => {
    renderSeat(1, { initiative: true });
    fireEvent.click(screen.getByTestId('seat-initiative-badge'));
    expect(screen.getByTestId('dungeon-popout-initiative-only')).toBeInTheDocument();
  });
});
