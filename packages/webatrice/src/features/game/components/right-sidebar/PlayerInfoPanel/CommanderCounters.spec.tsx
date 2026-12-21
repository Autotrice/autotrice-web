import { fireEvent, screen } from '@testing-library/react';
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
  { commanderRules = true, openPrompt }: { commanderRules?: boolean; openPrompt?: GameDialogs['openPrompt'] } = {},
) {
  return renderSeatCell(SPEC, seatId, {
    gameDialogs: openPrompt ? { openPrompt } : undefined,
    mutateState: (state) => {
      const game = state.games.games[1];
      game.info.commanderRules = commanderRules;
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

describe('CommanderCounters', () => {
  it('shows only the poison counter outside Commander-rules games (no tax, damage or designations)', () => {
    renderCommanderSeat(1, { commanderRules: false });
    expect(screen.queryByRole('group', { name: 'Commander counters' })).not.toBeInTheDocument();
    const group = screen.getByRole('group', { name: 'Poison counters' });
    const counterNodes = Array.from(group.querySelectorAll('[data-testid^="commander-counter-"]'));
    expect(counterNodes.map((n) => n.getAttribute('data-testid'))).toEqual(['commander-counter-poison']);
    expect(screen.getByTestId('commander-counter-poison')).toHaveTextContent('Psn1');
    expect(screen.queryByTestId('seat-monarch')).not.toBeInTheDocument();
    expect(screen.queryByTestId('seat-initiative')).not.toBeInTheDocument();
  });

  it('lets the owner step and set poison outside Commander-rules games', () => {
    const openPrompt = vi.fn();
    const { game } = renderCommanderSeat(1, { commanderRules: false, openPrompt });

    fireEvent.click(screen.getByRole('button', { name: 'Add one to Poison' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove one from Poison' }), { shiftKey: true });
    expect(vi.mocked(game.incCounter).mock.calls.map(([, params]) => params)).toEqual([
      { counterId: 22, delta: 1 },
      { counterId: 22, delta: -5 },
    ]);
    expect(screen.queryByRole('button', { name: /Damage from/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Tax/ })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Set Poison/ }));
    expect(openPrompt).toHaveBeenCalledTimes(1);
  });

  it('shows an opponent\'s non-zero poison read-only outside Commander-rules games', () => {
    renderCommanderSeat(2, { commanderRules: false });
    expect(screen.getByTestId('commander-counter-poison')).toHaveTextContent('Psn3');
    expect(screen.queryByTestId('commander-counter-tax')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Poison/ })).not.toBeInTheDocument();
  });

  it('renders nothing for an opponent with zero poison outside Commander-rules games', () => {
    renderSeatCell(SPEC, 2, {
      mutateState: (state) => {
        const game = state.games.games[1];
        game.info.commanderRules = false;
        game.players[2].counters[30] = create(ServerInfo_CounterSchema, { id: 30, name: 'poison', count: 0 });
      },
    });
    expect(screen.queryByTestId('commander-counter-poison')).not.toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Poison counters' })).not.toBeInTheDocument();
  });

  it('groups monarch/initiative badges and sorts counters semantically (poison, tax, damage)', () => {
    renderCommanderSeat(1);
    expect(screen.getByTestId('seat-monarch')).toBeInTheDocument();
    expect(screen.getByTestId('seat-initiative')).toBeInTheDocument();
    const group = screen.getByRole('group', { name: 'Commander counters' });
    const counterNodes = Array.from(group.querySelectorAll('[data-testid^="commander-counter-"]'));
    expect(counterNodes.map((n) => n.getAttribute('data-testid'))).toEqual([
      'commander-counter-poison',
      'commander-counter-tax',
      'commander-counter-damage',
    ]);
  });

  it('steps counters by 1 on click, by 5 on Shift-click, and opens the set prompt on label click', () => {
    const openPrompt = vi.fn();
    const { game } = renderCommanderSeat(1, { openPrompt });

    fireEvent.click(screen.getByRole('button', { name: 'Add one to Damage from Kenrith (Bob)' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add one to Damage from Kenrith (Bob)' }), { shiftKey: true });
    fireEvent.click(screen.getByRole('button', { name: 'Remove one from Poison' }), { shiftKey: true });

    expect(vi.mocked(game.incCounter).mock.calls.map(([, params]) => params)).toEqual([
      { counterId: 20, delta: 1 },
      { counterId: 20, delta: 5 },
      { counterId: 22, delta: -5 },
    ]);

    fireEvent.click(screen.getByRole('button', { name: /Set Damage from Kenrith \(Bob\)/ }));
    expect(openPrompt).toHaveBeenCalledTimes(1);
  });

  it('is read-only on an opponent seat and hides zero-count damage chips while keeping tax and non-zero counters', () => {
    renderCommanderSeat(2);
    expect(screen.getByTestId('commander-counter-poison')).toHaveTextContent('Psn3');
    expect(screen.getByTestId('commander-counter-tax')).toHaveTextContent('Tax0');
    expect(screen.queryByTestId('commander-counter-damage')).not.toBeInTheDocument();
    expect(screen.getByTestId('commander-counter-poison')).toHaveAttribute('title', 'Poison counters: 3 (10 is lethal)');
    expect(screen.getByTestId('commander-counter-tax').getAttribute('title')).toMatch(/^Commander tax for .*: 0$/);
    expect(screen.queryByRole('button', { name: /Add one to/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Set Poison/ })).not.toBeInTheDocument();
  });
});
