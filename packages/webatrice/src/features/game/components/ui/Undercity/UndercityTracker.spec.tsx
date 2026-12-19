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

function renderWithUndercity(
  seatId: number,
  {
    initiative = false,
    room = null,
    roomAnnotation,
    dungeonsCompletedCount = 0,
    completedDungeons = [],
  }: {
    initiative?: boolean;
    room?: number | null;
    roomAnnotation?: string;
    dungeonsCompletedCount?: number;
    completedDungeons?: string[];
  } = {},
) {
  return renderSeatCell(SPEC, seatId, {
    mutateState: (state) => {
      const game = state.games.games[1];
      game.info.commanderRules = true;
      const target = game.players[seatId];
      target.properties.initiative = initiative;
      target.properties.dungeonsCompletedCount = dungeonsCompletedCount;
      target.properties.completedDungeons = completedDungeons;
      const cards = room != null
        ? [create(ServerInfo_CardSchema, {
          id: 500 + seatId,
          name: 'Undercity',
          providerId: '',
          annotation: roomAnnotation,
          counterList: [create(ServerInfo_CardCounterSchema, { id: 1, counterType: 'room', value: room })],
        })]
        : [];
      target.zones.command = {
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

describe('UndercityTracker', () => {
  it('renders nothing for a player who has never taken the initiative or entered Undercity', () => {
    renderWithUndercity(2, { initiative: false, room: null, dungeonsCompletedCount: 0 });
    expect(screen.queryByTestId('undercity-tracker-2')).not.toBeInTheDocument();
  });

  it('tracks the active room uniquely per player and opens the full Undercity map on click', () => {
    const first = renderWithUndercity(1, {
      initiative: true,
      room: 5,
      roomAnnotation: 'Room: Arena',
      dungeonsCompletedCount: 1,
      completedDungeons: ['Undercity'],
    });
    const tracker = screen.getByTestId('undercity-tracker-1');
    expect(tracker).toHaveTextContent('Undercity.rooms.5.name');
    expect(tracker).toHaveTextContent('Undercity.completedBadge');
    expect(screen.queryByTestId('undercity-tracker-2')).not.toBeInTheDocument();

    fireEvent.click(tracker);
    const modal = screen.getByTestId('undercity-modal-1');
    expect(modal).toBeInTheDocument();
    expect(screen.getByTestId('undercity-current-5')).toBeInTheDocument();
    first.unmount();

    renderWithUndercity(2, { initiative: false, room: 3, roomAnnotation: 'Room: Lost Well' });
    expect(screen.getByTestId('undercity-tracker-2')).toHaveTextContent('Undercity.rooms.3.name');
  });
});
