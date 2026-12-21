import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DecisionDockProvider, useDecisionDock } from '../../ActionRail/DecisionDock';
import { GameReadOnlyProvider } from '../GameReadOnlyContext';
import type { ManaColorCode } from '../SeatCard/manaIndicators';
import ManaChoiceDialog from './ManaChoiceDialog';

function DockCountProbe() {
  const dock = useDecisionDock();
  return (
    <>
      <span data-testid="dock-count">{dock?.count}</span>
      <span data-testid="dock-player-initiated">{String(dock?.hasPlayerInitiated)}</span>
    </>
  );
}

describe('ManaChoiceDialog', () => {
  it('renders available mana color buttons and calls onChoose on click or keyboard shortcut', () => {
    const onChoose = vi.fn();
    const onDismiss = vi.fn();
    const onDismissAll = vi.fn();

    render(
      <ManaChoiceDialog
        choice={{ cardId: '10', cardName: 'Hallowed Fountain', options: ['W', 'U'], amount: 1 }}
        remainingCount={2}
        onChoose={onChoose}
        onDismiss={onDismiss}
        onDismissAll={onDismissAll}
      />,
    );

    const dialog = screen.getByRole('dialog');
    expect(dialog).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'PlayerInfoPanel.mana.U' }));
    expect(onChoose).toHaveBeenCalledWith('U');

    fireEvent.keyDown(window, { key: 'w' });
    expect(onChoose).toHaveBeenCalledWith('W');

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onDismiss).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'ManaChoiceDialog.skipAll' }));
    expect(onDismissAll).toHaveBeenCalledTimes(1);
  });

  it('shows secondary effects underneath only the options they apply to', () => {
    render(
      <ManaChoiceDialog
        choice={{
          cardId: '20',
          cardName: 'Shivan Reef',
          options: ['U', 'R', 'C'],
          amount: 1,
          optionDetails: [
            { color: 'U', abilityIndex: 1, amount: 1, selfDamage: 1 },
            { color: 'R', abilityIndex: 1, amount: 1, selfDamage: 1 },
            { color: 'C', abilityIndex: 0, amount: 1 },
          ],
        }}
        remainingCount={1}
        onChoose={vi.fn()}
        onDismiss={vi.fn()}
        onDismissAll={vi.fn()}
      />,
    );

    const blueBtn = screen.getByRole('button', { name: 'PlayerInfoPanel.mana.U' });
    const redBtn = screen.getByRole('button', { name: 'PlayerInfoPanel.mana.R' });
    const colorlessBtn = screen.getByRole('button', { name: 'PlayerInfoPanel.mana.C' });

    expect(blueBtn).toHaveTextContent('ManaChoiceDialog.dealsDamage');
    expect(redBtn).toHaveTextContent('ManaChoiceDialog.dealsDamage');
    expect(colorlessBtn).not.toHaveTextContent('ManaChoiceDialog.dealsDamage');
  });

  it('shows pay-life, trigger-damage, and sacrifice secondary effects under matching options', () => {
    render(
      <ManaChoiceDialog
        choice={{
          cardId: '21',
          cardName: 'Test Mana Source',
          options: ['W', 'U', 'B'],
          amount: 1,
          optionDetails: [
            { color: 'W', abilityIndex: 0, amount: 1, lifeCost: 1 },
            { color: 'U', abilityIndex: 0, amount: 1, triggerDamage: 1 },
            { color: 'B', abilityIndex: 1, amount: 1, sacrificesSelf: true },
          ],
        }}
        remainingCount={1}
        onChoose={vi.fn()}
        onDismiss={vi.fn()}
        onDismissAll={vi.fn()}
      />,
    );

    expect(screen.getByRole('button', { name: 'PlayerInfoPanel.mana.W' })).toHaveTextContent('ManaChoiceDialog.payLife');
    expect(screen.getByRole('button', { name: 'PlayerInfoPanel.mana.U' })).toHaveTextContent('ManaChoiceDialog.triggersDamage');
    expect(screen.getByRole('button', { name: 'PlayerInfoPanel.mana.B' })).toHaveTextContent('ManaChoiceDialog.sacrificesSelf');
  });

  it('lists the sacrifice candidates and picks one by click or number key', () => {
    const onChooseSacrifice = vi.fn();
    render(
      <ManaChoiceDialog
        choice={{
          cardId: '9',
          cardName: 'Ashnod\'s Altar',
          options: [],
          amount: 2,
          sacrifice: {
            candidates: [{ cardId: 12, name: 'Grizzly Bears' }, { cardId: 13, name: 'Llanowar Elves' }],
            cost: 'Creature',
          },
        }}
        remainingCount={1}
        onChoose={vi.fn()}
        onChooseSacrifice={onChooseSacrifice}
        onDismiss={vi.fn()}
        onDismissAll={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /Llanowar Elves/ }));
    expect(onChooseSacrifice).toHaveBeenCalledWith(13);
    fireEvent.keyDown(window, { key: '1' });
    expect(onChooseSacrifice).toHaveBeenCalledWith(12);
  });

  it('registers the whole mana queue so the rail can report what is still waiting', () => {
    render(
      <DecisionDockProvider>
        <DockCountProbe />
        <ManaChoiceDialog
          choice={{ cardId: '10', cardName: 'Hallowed Fountain', options: ['W'], amount: 1 }}
          remainingCount={3}
          onChoose={vi.fn()}
          onDismiss={vi.fn()}
          onDismissAll={vi.fn()}
        />
      </DecisionDockProvider>,
    );
    expect(screen.getByTestId('dock-count')).toHaveTextContent('3');
    expect(screen.getByTestId('dock-player-initiated')).toHaveTextContent('true');
  });

  it('ignores shortcut keys typed into a text field', () => {
    const onChoose = vi.fn();
    render(
      <ManaChoiceDialog
        choice={{ cardId: '10', cardName: 'Hallowed Fountain', options: ['W', 'U'], amount: 1 }}
        remainingCount={1}
        onChoose={onChoose}
        onDismiss={vi.fn()}
        onDismissAll={vi.fn()}
      />,
    );
    const input = document.createElement('input');
    document.body.appendChild(input);
    try {
      input.focus();
      fireEvent.keyDown(input, { key: 'w' });
      fireEvent.keyDown(input, { key: '1' });
      expect(onChoose).not.toHaveBeenCalled();
    } finally {
      input.remove();
    }
  });

  it('renders nothing in a read-only view, even without a dock', () => {
    render(
      <GameReadOnlyProvider value>
        <ManaChoiceDialog
          choice={{ cardId: '10', cardName: 'Hallowed Fountain', options: ['W'], amount: 1 }}
          remainingCount={1}
          onChoose={vi.fn()}
          onDismiss={vi.fn()}
          onDismissAll={vi.fn()}
        />
      </GameReadOnlyProvider>,
    );
    expect(screen.queryByTestId('mana-choice-dialog')).not.toBeInTheDocument();
  });

  // cockatrice-commander#1164
  it('lists the ways to pay the ability\'s cost and picks one by click or number key', () => {
    const onChooseSpend = vi.fn();
    render(
      <ManaChoiceDialog
        choice={{
          cardId: '9',
          cardName: 'Dimir Signet',
          options: [],
          amount: 2,
          spend: { options: ['U', 'B'] },
        }}
        remainingCount={1}
        onChoose={vi.fn()}
        onChooseSpend={onChooseSpend}
        onDismiss={vi.fn()}
        onDismissAll={vi.fn()}
      />,
    );
    expect(screen.getByText('ManaChoiceDialog.chooseSpend')).toBeInTheDocument();
    const buttons = screen.getAllByRole('button', { name: /ManaChoiceDialog.payWith/ });
    expect(buttons).toHaveLength(2);
    fireEvent.click(buttons[1]);
    expect(onChooseSpend).toHaveBeenCalledWith('B');
    fireEvent.keyDown(window, { key: '1' });
    expect(onChooseSpend).toHaveBeenCalledWith('U');
  });

  it('offers every X from 0 to the available counters before the colour', () => {
    const onChooseX = vi.fn();
    render(
      <ManaChoiceDialog
        choice={{
          cardId: '40',
          cardName: 'Any Storage',
          options: ['B', 'G'],
          amount: 3,
          x: { max: 3, available: 3, counterId: 100, combination: true },
        }}
        remainingCount={1}
        onChoose={vi.fn()}
        onChooseX={onChooseX}
        onDismiss={vi.fn()}
        onDismissAll={vi.fn()}
      />,
    );

    expect(screen.getByText('ManaChoiceDialog.chooseX')).toBeInTheDocument();
    // Colours wait until X is picked.
    expect(screen.queryByRole('button', { name: 'PlayerInfoPanel.mana.B' })).not.toBeInTheDocument();

    const xButtons = screen.getAllByRole('button', { name: 'ManaChoiceDialog.chooseXValue' });
    expect(xButtons).toHaveLength(4);
    fireEvent.click(xButtons[2]);
    expect(onChooseX).toHaveBeenCalledWith(2);

    fireEvent.keyDown(window, { key: '1' });
    expect(onChooseX).toHaveBeenLastCalledWith(1);
    // Space must reach the focused button: Number(' ') is 0, but it is not an X pick.
    expect(fireEvent.keyDown(window, { key: ' ' })).toBe(true);
    expect(onChooseX).not.toHaveBeenCalledWith(0);
    // Above the available counters: ignored.
    fireEvent.keyDown(window, { key: '9' });
    expect(onChooseX).toHaveBeenLastCalledWith(1);
  });

  it('fills one slot per mana by click or key, and Enter reaches the focused button until the slots are full', () => {
    const onChoose = vi.fn();
    const onUnpick = vi.fn();
    const onDismiss = vi.fn();
    const renderChoice = (picks?: ManaColorCode[]) => (
      <ManaChoiceDialog
        choice={{
          cardId: '50',
          cardName: 'Sunken Ruins',
          options: ['U', 'B'],
          amount: 2,
          combination: true,
          ...(picks ? { picks } : {}),
        }}
        remainingCount={1}
        onChoose={onChoose}
        onUnpick={onUnpick}
        onDismiss={onDismiss}
        onDismissAll={vi.fn()}
      />
    );
    const { rerender } = render(renderChoice());

    expect(screen.getByTestId('mana-slot-0')).toHaveAttribute('data-empty', 'true');
    expect(screen.getByTestId('mana-slot-1')).toHaveAttribute('data-empty', 'true');

    // Enter is left to the auto-focused color button while a slot is still open.
    expect(fireEvent.keyDown(window, { key: 'Enter' })).toBe(true);
    expect(onChoose).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'PlayerInfoPanel.mana.U' }));
    expect(onChoose).toHaveBeenCalledWith('U');

    rerender(renderChoice(['U']));
    expect(screen.getByTestId('mana-slot-0')).toHaveAttribute('data-color', 'U');
    expect(screen.getByTestId('mana-slot-1')).toHaveAttribute('data-empty', 'true');
    expect(fireEvent.keyDown(window, { key: 'Enter' })).toBe(true);
    expect(onChoose).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(window, { key: 'b' });
    expect(onChoose).toHaveBeenLastCalledWith('B');

    // A full set is already resolving: Enter is swallowed instead of picking again.
    rerender(renderChoice(['U', 'B']));
    expect(fireEvent.keyDown(window, { key: 'Enter' })).toBe(false);

    fireEvent.keyDown(window, { key: 'Backspace' });
    expect(onUnpick).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});
