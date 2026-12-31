import { fireEvent, screen, within } from '@testing-library/react';
import { create } from '@bufbuild/protobuf';
import { ServerInfo_CounterSchema } from '@autotrice/sockatrice/generated';

import { renderSeatCell, type SeatGameSpec } from '../../../__test-utils__/seatFixtures';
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

function renderCommanderSeat(
  seatId: number,
  {
    commanderRules = true, judge = false, openPrompt,
  }: { commanderRules?: boolean; judge?: boolean; openPrompt?: GameDialogs['openPrompt'] } = {},
) {
  return renderSeatCell(SPEC, seatId, {
    gameDialogs: openPrompt ? { openPrompt } : undefined,
    mutateState: (state) => {
      const game = state.games.games[1];
      game.info.commanderRules = commanderRules;
      game.judge = judge;
      const p1 = game.players[1];
      p1.properties.monarch = true;
      p1.properties.initiative = true;
      p1.counters[20] = create(ServerInfo_CounterSchema, { id: 20, name: 'Cmdr dmg: Kenrith (Bob)', count: 4 });
      p1.counters[21] = create(ServerInfo_CounterSchema, { id: 21, name: 'Tax: Atraxa', count: 2 });
      p1.counters[22] = create(ServerInfo_CounterSchema, { id: 22, name: 'poison', count: 1 });
      const p2 = game.players[2];
      p2.counters[30] = create(ServerInfo_CounterSchema, { id: 30, name: 'poison', count: 3 });
      p2.counters[31] = create(ServerInfo_CounterSchema, { id: 31, name: 'Cmdr dmg: Atraxa (Alice)', count: 0 });
      p2.counters[32] = create(ServerInfo_CounterSchema, { id: 32, name: 'Tax: Kenrith', count: 0 });
    },
  });
}

const openPopout = () => {
  fireEvent.click(screen.getByTestId('lifebox-counters-toggle'));
  return screen.getByTestId('lifebox-counters-popout');
};

describe('Commander counters in the life tile', () => {
  it('shows only poison in the strip and pop-out outside Commander-rules games (no tax, damage or designations)', () => {
    renderCommanderSeat(1, { commanderRules: false });
    expect(screen.getByTestId('commander-counter-poison')).toHaveTextContent('1');
    expect(screen.queryByTestId('commander-counter-damage')).not.toBeInTheDocument();
    expect(screen.queryByTestId('seat-monarch-crown')).not.toBeInTheDocument();
    expect(screen.queryByTestId('seat-initiative-badge')).not.toBeInTheDocument();

    const pop = within(openPopout());
    expect(pop.getByTestId('lifebox-pop-poison')).toBeInTheDocument();
    expect(pop.queryByTestId('lifebox-pop-damage')).not.toBeInTheDocument();
    expect(pop.queryByTestId('lifebox-pop-monarch')).not.toBeInTheDocument();
    expect(pop.queryByTestId('lifebox-pop-initiative')).not.toBeInTheDocument();
  });

  // The server refuses to lower poison or commander damage for anybody but a judge; tax stays free.
  it('offers a player no way to step poison or commander damage down', () => {
    renderCommanderSeat(1);
    openPopout();
    expect(screen.queryByRole('button', { name: 'Remove one from Poison' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Remove one from Bob · Kenrith' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add one to Poison' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add one to Bob · Kenrith' })).toBeInTheDocument();
  });

  it('lets the owner step and set poison from the pop-out outside Commander-rules games', () => {
    const openPrompt = vi.fn();
    const { game } = renderCommanderSeat(1, { commanderRules: false, judge: true, openPrompt });
    openPopout();

    fireEvent.click(screen.getByRole('button', { name: 'Add one to Poison' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove one from Poison' }), { shiftKey: true });
    expect(vi.mocked(game.incCounter).mock.calls.map(([, params]) => params)).toEqual([
      { counterId: 22, delta: 1 },
      { counterId: 22, delta: -5 },
    ]);
    expect(screen.queryByRole('button', { name: /Damage from/ })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Set Poison/ }));
    expect(openPrompt).toHaveBeenCalledTimes(1);
  });

  it('shows an opponent\'s non-zero poison read-only outside Commander-rules games', () => {
    renderCommanderSeat(2, { commanderRules: false });
    expect(screen.getByTestId('commander-counter-poison')).toHaveTextContent('3');
    openPopout();
    expect(screen.getByTestId('lifebox-pop-poison')).toHaveTextContent('3');
    expect(screen.queryByRole('button', { name: /Poison/ })).not.toBeInTheDocument();
  });

  it('shows no counter strip for an opponent with zero poison outside Commander-rules games', () => {
    renderSeatCell(SPEC, 2, {
      mutateState: (state) => {
        const game = state.games.games[1];
        game.info.commanderRules = false;
        game.players[2].counters[30] = create(ServerInfo_CounterSchema, { id: 30, name: 'poison', count: 0 });
      },
    });
    expect(screen.queryByTestId('commander-counter-poison')).not.toBeInTheDocument();
  });

  it('keeps monarch and initiative on their badges and lists them as status rows in the pop-out', () => {
    renderCommanderSeat(1);
    expect(screen.getByTestId('seat-monarch-crown')).toBeInTheDocument();
    expect(screen.getByTestId('seat-initiative-badge')).toBeInTheDocument();
    // The strip holds counters only: commander damage first, then poison.
    const summary = screen.getByTestId('lifebox-summary');
    const ids = Array.from(summary.querySelectorAll('[data-testid^="commander-counter-"]'))
      .map((n) => n.getAttribute('data-testid'));
    expect(ids).toEqual(['commander-counter-damage', 'commander-counter-poison']);
    expect(within(summary).queryByTestId('seat-monarch')).not.toBeInTheDocument();

    const pop = within(openPopout());
    expect(pop.getByTestId('lifebox-pop-monarch')).toHaveTextContent('Yes');
    expect(pop.getByTestId('lifebox-pop-initiative')).toHaveTextContent('Yes');
  });

  it('steps counters by 1 on click, by 5 on Shift-click, and opens the set prompt on value click', () => {
    const openPrompt = vi.fn();
    const { game } = renderCommanderSeat(1, { judge: true, openPrompt });
    openPopout();

    fireEvent.click(screen.getByRole('button', { name: 'Add one to Bob · Kenrith' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add one to Bob · Kenrith' }), { shiftKey: true });
    fireEvent.click(screen.getByRole('button', { name: 'Remove one from Poison' }), { shiftKey: true });

    expect(vi.mocked(game.incCounter).mock.calls.map(([, params]) => params)).toEqual([
      { counterId: 20, delta: 1 },
      { counterId: 20, delta: 5 },
      { counterId: 22, delta: -5 },
    ]);

    fireEvent.click(screen.getByRole('button', { name: /Set Bob · Kenrith/ }));
    expect(openPrompt).toHaveBeenCalledTimes(1);
  });

  it('is read-only on an opponent seat and keeps zero-count damage out of the strip', () => {
    renderCommanderSeat(2);
    expect(screen.getByTestId('commander-counter-poison')).toHaveTextContent('3');
    expect(screen.getByTestId('commander-counter-poison')).toHaveAttribute('title', 'Poison counters: 3 (10 is lethal)');
    expect(screen.queryByTestId('commander-counter-damage')).not.toBeInTheDocument();
    openPopout();
    // Zero damage still lists in the pop-out, but no row is editable.
    expect(screen.getByTestId('lifebox-pop-damage')).toHaveTextContent('0');
    expect(screen.queryByRole('button', { name: /Add one to/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Set Poison/ })).not.toBeInTheDocument();
  });

  it('hides the counter strip when nothing is held but keeps the pop-out reachable', () => {
    renderSeatCell(SPEC, 2, {
      mutateState: (state) => {
        state.games.games[1].info.commanderRules = true;
      },
    });
    expect(screen.queryByTestId('commander-counter-poison')).not.toBeInTheDocument();
    expect(screen.queryByTestId('commander-counter-damage')).not.toBeInTheDocument();
    expect(screen.getByTestId('lifebox-summary').querySelector('[class*="divide-x"]')).toBeNull();
    expect(openPopout()).toBeInTheDocument();
  });
});
