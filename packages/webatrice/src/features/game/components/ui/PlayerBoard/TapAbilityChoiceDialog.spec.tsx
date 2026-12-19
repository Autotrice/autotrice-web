import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { CardAbility } from '@cockatrice/sockatrice';

import { DecisionDockProvider, useDecisionDock } from '../../ActionRail/DecisionDock';
import TapAbilityChoiceDialog from './TapAbilityChoiceDialog';

function DockCountProbe() {
  const dock = useDecisionDock();
  return (
    <>
      <span data-testid="dock-count">{dock?.count}</span>
      <span data-testid="dock-player-initiated">{String(dock?.hasPlayerInitiated)}</span>
    </>
  );
}

const ABILITIES: CardAbility[] = [
  {
    index: 0,
    text: 'Move a counter of each kind not on Test Keeper onto it.',
    cost: 'T',
    isManaAbility: false,
    isCycling: false,
    zone: 'table',
    abilityKey: '',
    automated: true,
    reason: '',
  },
  {
    index: 1,
    text: 'Move one or more counters from Test Keeper onto another permanent. If you do, draw a card.',
    cost: 'U T',
    isManaAbility: false,
    isCycling: false,
    zone: 'table',
    abilityKey: '',
    automated: true,
    reason: '',
  },
];

describe('TapAbilityChoiceDialog', () => {
  it('renders tap abilities with formatted costs and calls onChoose by click or number shortcut', () => {
    const onChoose = vi.fn();
    const onDismiss = vi.fn();
    const onDismissAll = vi.fn();

    render(
      <TapAbilityChoiceDialog
        choice={{ cardId: 42, cardName: 'Test Keeper', abilities: ABILITIES }}
        remainingCount={2}
        onChoose={onChoose}
        onDismiss={onDismiss}
        onDismissAll={onDismissAll}
      />,
    );

    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText('{T}')).toBeInTheDocument();
    expect(screen.getByText('{U}, {T}')).toBeInTheDocument();

    fireEvent.click(screen.getByText(ABILITIES[1].text));
    expect(onChoose).toHaveBeenCalledWith(1);

    fireEvent.keyDown(window, { key: '1' });
    expect(onChoose).toHaveBeenCalledWith(0);

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onDismiss).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'TapAbilityChoiceDialog.skipAll' }));
    expect(onDismissAll).toHaveBeenCalledTimes(1);
  });

  it('registers the whole tap-ability queue so the rail can report what is still waiting', () => {
    render(
      <DecisionDockProvider>
        <DockCountProbe />
        <TapAbilityChoiceDialog
          choice={{ cardId: 42, cardName: 'Test Keeper', abilities: ABILITIES }}
          remainingCount={2}
          onChoose={vi.fn()}
          onDismiss={vi.fn()}
          onDismissAll={vi.fn()}
        />
      </DecisionDockProvider>,
    );
    expect(screen.getByTestId('dock-count')).toHaveTextContent('2');
    expect(screen.getByTestId('dock-player-initiated')).toHaveTextContent('true');
  });
});
