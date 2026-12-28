import { fireEvent, screen, within } from '@testing-library/react';
import { create } from '@bufbuild/protobuf';
import {
  ServerInfo_CardCounterSchema,
  ServerInfo_CardSchema,
  ServerInfo_CounterSchema,
  ServerInfo_Zone_ZoneType,
  type ServerInfo_CardCounter,
} from '@autotrice/sockatrice/generated';

import { pointerDrag, renderSeatCell, type SeatGameSpec } from '../../../__test-utils__/seatFixtures';
import type { GameDialogs } from '../../../hooks/dialogs/gameDialogs.types';

vi.mock('../../../../../services/cards/catalog/lookup', async () =>
  (await import('../../../__test-utils__/unknownCardCatalog')).unknownCardCatalog());

const SPEC: SeatGameSpec = {
  localPlayerId: 1,
  seats: [
    { playerId: 1, name: 'Alice', life: 40 },
    { playerId: 2, name: 'Bob', life: 40 },
  ],
};

function renderWithCommandZone(
  seatId: number,
  {
    commanderRules = true,
    cards = [{ id: 99, name: 'Atraxa' }],
    taxCounters = [{ name: 'Tax: Atraxa', count: 2 }],
    openZoneView,
    canAct = true,
  }: {
    commanderRules?: boolean;
    cards?: { id: number; name: string; annotation?: string; counterList?: ServerInfo_CardCounter[] }[];
    taxCounters?: { name: string; count: number }[];
    openZoneView?: GameDialogs['openZoneView'];
    canAct?: boolean;
  } = {},
) {
  return renderSeatCell(SPEC, seatId, {
    gameDialogs: openZoneView ? { openZoneView } : undefined,
    cardVisualState: { canActFor: (id: number) => canAct && id === 1 },
    mutateState: (state) => {
      const game = state.games.games[1];
      game.info.commanderRules = commanderRules;
      const byId: Record<number, ReturnType<typeof create<typeof ServerInfo_CardSchema>>> = {};
      for (const c of cards) {
        byId[c.id] = create(ServerInfo_CardSchema, {
          id: c.id,
          name: c.name,
          providerId: '',
          ...(c.annotation ? { annotation: c.annotation } : {}),
          ...(c.counterList ? { counterList: c.counterList } : {}),
        });
      }
      const target = game.players[seatId];
      target.zones.command = {
        name: 'command',
        type: ServerInfo_Zone_ZoneType.PublicZone,
        withCoords: false,
        cardCount: cards.length,
        order: cards.map((c) => c.id),
        byId,
        alwaysRevealTopCard: false,
        alwaysLookAtTopCard: false,
      };
      taxCounters.forEach((counter, i) => {
        target.counters[40 + i] = create(ServerInfo_CounterSchema, {
          id: 40 + i,
          name: counter.name,
          count: counter.count,
        });
      });
    },
  });
}

describe('CommandZonePile', () => {
  it('renders nothing outside Commander-rules games', () => {
    renderWithCommandZone(1, { commanderRules: false });
    expect(screen.queryByRole('group', { name: 'Command zone' })).not.toBeInTheDocument();
  });

  it('shows the commander card and tax, and opens cast, battlefield and view actions on context menu', () => {
    const openZoneView = vi.fn();
    const first = renderWithCommandZone(1, { openZoneView });
    const tile = screen.getByRole('button', { name: 'Atraxa, commander tax 2' });
    expect(tile).toBeInTheDocument();
    expect(within(tile).getByText('+2')).toBeInTheDocument();

    fireEvent.contextMenu(tile);
    fireEvent.click(screen.getByRole('menuitem', { name: 'View command zone' }));
    expect(openZoneView).toHaveBeenCalledWith({ playerId: 1, zoneName: 'command' });

    fireEvent.contextMenu(tile);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Cast (to stack)' }));
    expect(vi.mocked(first.game.moveCard).mock.calls[0]?.[1]).toMatchObject({
      startZone: 'command',
      targetZone: 'stack',
      cardsToMove: { card: [{ cardId: 99 }] },
    });
    first.unmount();

    const second = renderWithCommandZone(1);
    fireEvent.contextMenu(screen.getByRole('button', { name: 'Atraxa, commander tax 2' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Put onto battlefield' }));
    expect(vi.mocked(second.game.moveCard).mock.calls[0]?.[1]).toMatchObject({
      startZone: 'command',
      targetZone: 'table',
      cardsToMove: { card: [{ cardId: 99 }] },
    });
  });

  it('shows an empty command zone slot when empty and lets the player view it', () => {
    const openZoneView = vi.fn();
    renderWithCommandZone(1, { cards: [], openZoneView });
    fireEvent.click(screen.getByRole('button', { name: 'Command zone, 0 cards' }));
    expect(openZoneView).toHaveBeenCalledWith({ playerId: 1, zoneName: 'command' });
  });

  it('renders a command-zone emblem as a read-only object with only a view action', () => {
    const { game } = renderWithCommandZone(1, {
      cards: [{
        id: 98,
        name: 'The Ring',
        counterList: [create(ServerInfo_CardCounterSchema, { id: 50, counterType: 'level', value: 3 })],
      }],
      taxCounters: [],
    });
    const tile = screen.getByRole('button', { name: 'Command zone object: The Ring' });
    expect(tile.querySelector('.lucide-crown')).toBeNull();
    expect(tile.querySelector('.lucide-sparkles')).not.toBeNull();
    expect(within(tile).queryByText(/^\+\d+$/)).not.toBeInTheDocument();

    fireEvent.contextMenu(tile);
    expect(screen.getAllByRole('menuitem')).toHaveLength(1);
    expect(screen.getByRole('menuitem', { name: 'View command zone' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Cast (to stack)' })).not.toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Put onto battlefield' })).not.toBeInTheDocument();

    pointerDrag(tile, { x: 10, y: 10 }, { x: 11, y: 11 });
    expect(game.moveCard).not.toHaveBeenCalled();
  });

  it('keeps a commander castable while an emblem in the same zone stays read-only', () => {
    const ring = {
      id: 98,
      name: 'The Ring',
      counterList: [create(ServerInfo_CardCounterSchema, { id: 50, counterType: 'level', value: 2 })],
    };
    const first = renderWithCommandZone(1, { cards: [{ id: 99, name: 'Atraxa' }, ring] });
    fireEvent.contextMenu(screen.getByRole('button', { name: 'Atraxa, commander tax 2' }));
    expect(screen.getByRole('menuitem', { name: 'Cast (to stack)' })).toBeInTheDocument();
    first.unmount();

    renderWithCommandZone(1, { cards: [{ id: 99, name: 'Atraxa' }, ring] });
    fireEvent.contextMenu(screen.getByRole('button', { name: 'Command zone object: The Ring' }));
    expect(screen.getByRole('menuitem', { name: 'View command zone' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Cast (to stack)' })).not.toBeInTheDocument();
  });

  it('still treats a commander with a zero tax counter as castable', () => {
    renderWithCommandZone(1, { taxCounters: [{ name: 'Tax: Atraxa', count: 0 }] });
    const tile = screen.getByRole('button', { name: 'Atraxa, commander tax 0' });
    expect(within(tile).queryByText('+0')).not.toBeInTheDocument();
    expect(within(tile).getByTestId('command-tax-badge')).toBeInTheDocument();
    fireEvent.contextMenu(tile);
    expect(screen.getByRole('menuitem', { name: 'Cast (to stack)' })).toBeInTheDocument();
  });

  it('lets opponents view the public command zone but does not let them move it', () => {
    const openZoneView = vi.fn();
    const { game } = renderWithCommandZone(2, { openZoneView });
    const tile = screen.getByRole('button', { name: 'Atraxa, commander tax 2' });
    expect(tile).not.toHaveAttribute('aria-haspopup');
    pointerDrag(tile, { x: 10, y: 10 }, { x: 11, y: 11 });
    expect(game.moveCard).not.toHaveBeenCalled();
    fireEvent.click(tile);
    expect(openZoneView).toHaveBeenCalledWith({ playerId: 2, zoneName: 'command' });
  });

  it('disables casting and dragging when canActFor denies the local seat (e.g. conceded or pre-start)', () => {
    const openZoneView = vi.fn();
    const { game } = renderWithCommandZone(1, { openZoneView, canAct: false });
    const tile = screen.getByRole('button', { name: 'Atraxa, commander tax 2' });
    expect(tile).not.toHaveAttribute('aria-haspopup');
    pointerDrag(tile, { x: 10, y: 10 }, { x: 11, y: 11 });
    expect(game.moveCard).not.toHaveBeenCalled();
    fireEvent.click(tile);
    expect(openZoneView).toHaveBeenCalledWith({ playerId: 1, zoneName: 'command' });
  });

  it('filters Undercity out of commander tax tiles and leaves the tracker to the sidebar dungeon badge', () => {
    renderWithCommandZone(1, {
      cards: [
        { id: 99, name: 'Atraxa' },
        { id: 100, name: 'Undercity', annotation: 'Room: Forge' },
      ],
    });
    expect(screen.getByRole('button', { name: 'Atraxa, commander tax 2' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Undercity, commander tax/ })).not.toBeInTheDocument();
    expect(screen.queryByTestId('undercity-tracker-1')).not.toBeInTheDocument();
    expect(screen.getByTestId('seat-dungeon-badge')).toBeInTheDocument();
  });

  it('shows no dungeon badge when the player has no Undercity, initiative, or completed dungeons', () => {
    renderWithCommandZone(2, { cards: [{ id: 99, name: 'Atraxa' }] });
    expect(screen.queryByTestId('seat-dungeon-badge')).not.toBeInTheDocument();
    expect(screen.queryByTestId('seat-initiative-badge')).not.toBeInTheDocument();
  });
});
