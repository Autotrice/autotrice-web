import { fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { create } from '@bufbuild/protobuf';
import { ServerInfo_CounterSchema } from '@autotrice/sockatrice/generated';

import { renderSeatCell, type SeatGameSpec } from '../../../__test-utils__/seatFixtures';
import { counterShade } from './LifeBoxCounters';

vi.mock('../../../../../services/cards/catalog/lookup', async () =>
  (await import('../../../__test-utils__/unknownCardCatalog')).unknownCardCatalog());

describe('counterShade', () => {
  it.each([
    ['damage', 0, 0],
    ['damage', 10, 10],
    ['damage', 15, 18],
    ['damage', 20, 35],
    ['damage', 21, 50],
    ['damage', 30, 50],
    ['poison', 0, 0],
    ['poison', 4, 10],
    ['poison', 7, 20],
    ['poison', 9, 35],
    ['poison', 10, 50],
    ['poison', 12, 50],
  ] as const)('%s %i maps to shade %i', (kind, n, shade) => {
    expect(counterShade(kind, n)).toBe(shade);
  });

  it('interpolates between control points and never goes negative', () => {
    expect(counterShade('damage', 12.5)).toBeCloseTo(14);
    expect(counterShade('poison', 5.5)).toBeCloseTo(15);
    expect(counterShade('poison', -3)).toBe(0);
  });
});

const SPEC: SeatGameSpec = {
  localPlayerId: 1,
  seats: [{ playerId: 1, name: 'Alice', life: 40 }, { playerId: 2, name: 'Bob', life: 40 }],
};

function renderSeat(counters: Record<number, [string, number]>, commanderRules = true) {
  return renderSeatCell(SPEC, 1, {
    mutateState: (state) => {
      const game = state.games.games[1];
      game.info.commanderRules = commanderRules;
      for (const [id, [name, count]] of Object.entries(counters)) {
        game.players[1].counters[Number(id)] = create(ServerInfo_CounterSchema, { id: Number(id), name, count });
      }
    },
  });
}

describe('LifeBoxCounters strip', () => {
  it('uses the themed danger fill and dark text below shade 40', () => {
    renderSeat({ 22: ['poison', 4] });
    const cell = screen.getByTestId('commander-counter-poison');
    expect(cell.style.backgroundColor).toContain('var(--status-danger-bg)');
    expect(cell).not.toHaveClass('text-white');
  });

  it('keeps the themed text on a partly transparent fill so it stays readable on light palettes', () => {
    renderSeat({ 22: ['poison', 9] });
    expect(screen.getByTestId('commander-counter-poison')).not.toHaveClass('text-white');
  });

  it('marks lethal poison with a white ring', () => {
    renderSeat({ 22: ['poison', 10] });
    expect(screen.getByTestId('commander-counter-poison')).toHaveClass('text-white', 'ring-white', 'font-extrabold');
  });

  it('shades commander damage on the damage ramp', () => {
    renderSeat({ 20: ['Cmdr dmg: Kenrith (Bob)', 20] });
    expect(screen.getByTestId('commander-counter-damage').style.backgroundColor).toContain('var(--status-danger-bg)');
    renderSeat({ 21: ['Cmdr dmg: Kenrith (Bob)', 21] });
    expect(screen.getAllByTestId('commander-counter-damage')[1]).toHaveClass('text-white');
  });

  it('hides the strip when no counters are active, keeping only the pop-out toggle', () => {
    renderSeat({ 22: ['poison', 0], 20: ['Cmdr dmg: Kenrith (Bob)', 0] });
    const summary = screen.getByTestId('lifebox-summary');
    expect(summary.className).not.toContain('divide-x');
    expect(screen.queryByTestId('commander-counter-poison')).not.toBeInTheDocument();
    expect(screen.queryByTestId('commander-counter-damage')).not.toBeInTheDocument();
    expect(screen.getByTestId('lifebox-counters-toggle')).toBeInTheDocument();
  });

  it('shows the strip once a counter is held, damage before poison', () => {
    renderSeat({ 22: ['poison', 1], 20: ['Cmdr dmg: Kenrith (Bob)', 3] });
    expect(screen.getByTestId('lifebox-summary').className).toContain('divide-x');
    const ids = Array.from(screen.getByTestId('lifebox-summary').querySelectorAll('[data-testid^="commander-counter-"]'))
      .map((n) => n.getAttribute('data-testid'));
    expect(ids).toEqual(['commander-counter-damage', 'commander-counter-poison']);
  });
});

describe('LifeBoxCounters named counters and keys', () => {
  it('shows known named counters with their translated label', () => {
    renderSeat({ 30: ['ENERGY', 3] });
    expect(screen.getByTitle('Energy: 3')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('lifebox-counters-toggle'));
    expect(screen.getByRole('button', { name: 'Set Energy (currently 3)' })).toBeInTheDocument();
    expect(screen.queryByText('ENERGY')).not.toBeInTheDocument();
  });

  it('keeps the raw name for unknown named counters', () => {
    renderSeat({ 30: ['Charge', 2] });
    expect(screen.getByTitle('Charge: 2')).toBeInTheDocument();
  });

  it('does not let keys from the toggle or pop-out reach the life box', async () => {
    const user = userEvent.setup();
    const { game } = renderSeat({ 30: ['rad', 1] });
    const toggle = screen.getByTestId('lifebox-counters-toggle');
    toggle.focus();
    await user.keyboard('{Enter}');
    expect(screen.getByTestId('lifebox-counters-popout')).toBeInTheDocument();
    fireEvent.keyDown(screen.getByTestId('lifebox-counters-popout'), { key: 'ArrowUp' });
    fireEvent.keyDown(toggle, { key: 'ArrowUp' });
    expect(game.incCounter).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog', { name: /life/i })).not.toBeInTheDocument();
  });

  it('closes the pop-out on Escape and returns focus to the toggle', () => {
    renderSeat({ 30: ['rad', 1] });
    fireEvent.click(screen.getByTestId('lifebox-counters-toggle'));
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(screen.queryByTestId('lifebox-counters-popout')).not.toBeInTheDocument();
    expect(screen.getByTestId('lifebox-counters-toggle')).toHaveFocus();
  });
});
