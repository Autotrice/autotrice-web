import { useEffect, useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { GameCommands } from '@autotrice/sockatrice';
import { ESCAPE_OVERLAY, registerEscape } from '../../../hooks/escapeStack';
import { GameReadOnlyProvider } from '../GameReadOnlyContext';
import ManaChoiceDialog from './ManaChoiceDialog';
import PayCostDialog from './PayCostDialog';

const NONE = { w: 0, u: 0, b: 0, r: 0, g: 0, c: 0 };

function plan(overrides: Partial<GameCommands.PayCostPlan> = {}): GameCommands.PayCostPlan {
  return {
    status: 'forced',
    paid: false,
    cost: '2 W',
    baseCost: '2 W',
    commanderTax: 0,
    pool: { ...NONE, w: 1, g: 2 },
    spend: { ...NONE, w: 1, g: 2 },
    life: 0,
    shortfall: 0,
    reasons: [],
    issues: [],
    sources: [],
    needsTap: false,
    adjustments: [],
    ...overrides,
  };
}

describe('PayCostDialog', () => {
  it('renders the cost, the pool and what the server would spend', () => {
    render(<PayCostDialog cardName="Swords" plan={plan({ commanderTax: 2 })} onConfirm={vi.fn()} onCancel={vi.fn()} />);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByTestId('pay-cost-cost')).toHaveTextContent('2 W');
    expect(screen.getByText(/PayCostDialog\.commanderTax/)).toBeInTheDocument();
    expect(screen.getByLabelText('PayCostDialog.pool G')).toHaveTextContent('2');
    expect(screen.getByLabelText('PayCostDialog.spend W')).toHaveTextContent('1');
    expect(screen.getByLabelText('PayCostDialog.spend U')).toHaveTextContent('0');
    expect(screen.getByRole('status')).toHaveTextContent('PayCostDialog.forced');
  });

  it('renders the shared cost panel chrome', () => {
    render(<PayCostDialog cardName="Swords" plan={plan()} onConfirm={vi.fn()} onCancel={vi.fn()} />);
    expect(screen.getByRole('dialog')).toHaveAttribute('data-cost-panel');
    expect(screen.getByTestId('prompt-dialog-scroll')).toBeInTheDocument();
  });

  it('offers paying by hand inside the panel, and sends nothing', () => {
    const onConfirm = vi.fn();
    const onPayByHand = vi.fn();
    render(
      <PayCostDialog cardName="Swords" plan={plan()} onConfirm={onConfirm} onPayByHand={onPayByHand} onCancel={vi.fn()} />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'PayCostDialog.payByHand' }));
    expect(onPayByHand).toHaveBeenCalledOnce();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('defaults paying by hand to closing the panel', () => {
    const onCancel = vi.fn();
    render(<PayCostDialog cardName="Swords" plan={plan()} onConfirm={vi.fn()} onCancel={onCancel} />);
    fireEvent.click(screen.getByRole('button', { name: 'PayCostDialog.payByHand' }));
    expect(onCancel).toHaveBeenCalledOnce();
  });

  it('confirm sends the planned spend', () => {
    const onConfirm = vi.fn();
    render(<PayCostDialog cardName="Swords" plan={plan()} onConfirm={onConfirm} onCancel={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'PayCostDialog.confirm' }));
    expect(onConfirm).toHaveBeenCalledWith({ ...NONE, w: 1, g: 2 }, 0);
  });

  it('lets the caster adjust the spend within the pool before confirming', () => {
    const onConfirm = vi.fn();
    render(
      <PayCostDialog
        cardName="Swords"
        plan={plan({ status: 'needsChoice', spend: { ...NONE, w: 1 } })}
        onConfirm={onConfirm}
        onCancel={vi.fn()}
      />,
    );
    expect(screen.getByRole('status')).toHaveTextContent('PayCostDialog.needsChoice');
    fireEvent.click(screen.getAllByRole('button', { name: 'PayCostDialog.increase' })[4]);
    fireEvent.click(screen.getAllByRole('button', { name: 'PayCostDialog.increase' })[4]);
    expect(screen.getByLabelText('PayCostDialog.spend G')).toHaveTextContent('2');
    expect(screen.getAllByRole('button', { name: 'PayCostDialog.increase' })[4]).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'PayCostDialog.confirmAnyway' }));
    expect(onConfirm).toHaveBeenCalledWith({ ...NONE, w: 1, g: 2 }, 0);
  });

  it('shows the shortfall when the pool cannot pay', () => {
    render(
      <PayCostDialog
        cardName="Swords"
        plan={plan({ status: 'insufficient', shortfall: 2, issues: ['not enough W'] })}
        onConfirm={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    expect(screen.getByRole('status')).toHaveTextContent('PayCostDialog.insufficient');
    expect(screen.getByText('not enough W')).toBeInTheDocument();
  });

  it.each([
    ['unsupportedCommand', 'PayCostDialog.unsupportedCommand'],
    ['refused', 'PayCostDialog.refused'],
  ] as const)('shows a %s refusal with no way to confirm', (error, text) => {
    const onCancel = vi.fn();
    render(<PayCostDialog cardName="Swords" plan={null} error={error} onConfirm={vi.fn()} onCancel={onCancel} />);
    expect(screen.getByRole('status')).toHaveTextContent(text);
    expect(screen.queryByRole('button', { name: 'PayCostDialog.confirm' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'PayCostDialog.confirmAnyway' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'PayCostDialog.cancel' }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('Escape dismisses it', () => {
    const onCancel = vi.fn();
    render(<PayCostDialog cardName="Swords" plan={plan()} onConfirm={vi.fn()} onCancel={onCancel} />);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('shows no kick controls unless the card offers them', () => {
    render(<PayCostDialog cardName="Swords" plan={plan()} onKickerChange={vi.fn()} onConfirm={vi.fn()} onCancel={vi.fn()} />);
    expect(screen.queryByLabelText('PayCostDialog.kick')).toBeNull();
    expect(screen.queryByText('PayCostDialog.buyback')).toBeNull();
  });

  it('toggles kicker and buyback and steps multikicker through onKickerChange', () => {
    const onKickerChange = vi.fn();
    render(
      <PayCostDialog
        cardName="Rite"
        plan={plan()}
        kickerOptions={{ kicker: true, multikicker: true, buyback: true }}
        kickerChoice={{ kicks: 1, buyback: false }}
        onKickerChange={onKickerChange}
        onConfirm={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByLabelText('PayCostDialog.kick'));
    expect(onKickerChange).toHaveBeenLastCalledWith({ kicks: 0, buyback: false });
    fireEvent.click(screen.getByLabelText('PayCostDialog.moreKicks'));
    expect(onKickerChange).toHaveBeenLastCalledWith({ kicks: 2, buyback: false });
    fireEvent.click(screen.getByLabelText('PayCostDialog.buyback'));
    expect(onKickerChange).toHaveBeenLastCalledWith({ kicks: 1, buyback: true });
  });

  describe('X cost', () => {
    const xPlan = plan({ status: 'unsupported', cost: '', baseCost: 'X U', reasons: ['cost:X'], spend: NONE });

    it('shows no X input for a cost without X', () => {
      render(<PayCostDialog cardName="Swords" plan={plan()} onConfirm={vi.fn()} onCancel={vi.fn()} />);
      expect(screen.queryByRole('spinbutton')).not.toBeInTheDocument();
    });

    it('asks for X, reports the chosen value and holds Pay until X is chosen', () => {
      const onXChange = vi.fn();
      const { rerender } = render(
        <PayCostDialog cardName="Insight" plan={xPlan} hasX x={null} onXChange={onXChange} onConfirm={vi.fn()} onCancel={vi.fn()} />,
      );
      expect(screen.getByRole('button', { name: 'PayCostDialog.confirmAnyway' })).toBeDisabled();
      fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '3' } });
      expect(onXChange).toHaveBeenCalledWith(3);

      rerender(
        <PayCostDialog
          cardName="Insight"
          plan={plan({ cost: '3 U', baseCost: 'X U', xPaid: 3, spend: { ...NONE, w: 1 } })}
          hasX
          x={3}
          onXChange={onXChange}
          onConfirm={vi.fn()}
          onCancel={vi.fn()}
        />,
      );
      expect(screen.getByTestId('pay-cost-x-paid')).toHaveTextContent('PayCostDialog.xPaid');
      expect(screen.getByRole('button', { name: 'PayCostDialog.confirm' })).toBeEnabled();
    });
  });

  describe('suggested sources', () => {
    const SOURCES: GameCommands.PayCostPlan['sources'] = [
      { cardId: 5, cardName: 'Forest', abilityIndex: 0, produces: 'G', choose: false, amount: 1 },
      {
        cardId: 6,
        cardName: 'Llanowar Elves',
        abilityIndex: 1,
        abilityKey: 'add-ability:6:1',
        produces: 'G',
        choose: true,
        amount: 1,
      },
    ];

    it('lists each source with its name and production', () => {
      render(<PayCostDialog cardName="Swords" plan={plan({ sources: SOURCES })} onConfirm={vi.fn()} onCancel={vi.fn()} />);
      expect(screen.getByText('PayCostDialog.sourcesTitle')).toBeInTheDocument();
      expect(screen.getByText('Forest')).toBeInTheDocument();
      expect(screen.getByText('Llanowar Elves')).toBeInTheDocument();
      expect(screen.getAllByText('G × 1')).toHaveLength(2);
    });

    it('shows colour buttons for a choose source, selects one, and Pay confirms', () => {
      const onConfirm = vi.fn();
      const onSourceChoose = vi.fn();
      const { rerender } = render(
        <PayCostDialog
          cardName="Swords"
          plan={plan({ sources: SOURCES })}
          sourcePicks={{}}
          onSourceChoose={onSourceChoose}
          onConfirm={onConfirm}
          onCancel={vi.fn()}
        />,
      );
      expect(screen.queryByRole('button', { name: 'PayCostDialog.sourceChoose G' })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'PayCostDialog.sourceTap' })).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'PayCostDialog.sourceChoose G' }));
      expect(onSourceChoose).toHaveBeenCalledWith(6, ['G']);

      rerender(
        <PayCostDialog
          cardName="Swords"
          plan={plan({ sources: SOURCES })}
          sourcePicks={{ 6: ['G'] }}
          onSourceChoose={onSourceChoose}
          onConfirm={onConfirm}
          onCancel={vi.fn()}
        />,
      );
      expect(screen.getByTestId('pay-cost-source-selected-6')).toHaveTextContent('PayCostDialog.sourceSelected');
      fireEvent.click(screen.getByRole('button', { name: 'PayCostDialog.confirm' }));
      expect(onConfirm).toHaveBeenCalled();
    });

    it('taps a plain source as it is', () => {
      const onSourceChoose = vi.fn();
      render(
        <PayCostDialog
          cardName="Swords"
          plan={plan({ sources: [SOURCES[0]] })}
          sourcePicks={{}}
          onSourceChoose={onSourceChoose}
          onConfirm={vi.fn()}
          onCancel={vi.fn()}
        />,
      );
      fireEvent.click(screen.getByRole('button', { name: 'PayCostDialog.sourceTap' }));
      expect(onSourceChoose).toHaveBeenCalledWith(5, []);
    });

    it('shows no source rows when the plan has none', () => {
      render(<PayCostDialog cardName="Swords" plan={plan()} onConfirm={vi.fn()} onCancel={vi.fn()} />);
      expect(screen.queryByTestId('pay-cost-sources')).not.toBeInTheDocument();
    });

    it('hides the source rows once the plan is paid', () => {
      render(
        <PayCostDialog cardName="Swords" plan={plan({ paid: true, sources: SOURCES })} onConfirm={vi.fn()} onCancel={vi.fn()} />,
      );
      expect(screen.queryByTestId('pay-cost-sources')).not.toBeInTheDocument();
    });
  });

  describe('over a queued mana choice', () => {
    type ManaChoiceProps = Parameters<typeof ManaChoiceDialog>[0];

    function BothSurfaces({
      onChoose,
      onDismiss,
      onCancel,
      onConfirm = vi.fn(),
      choice = { cardId: '10', cardName: 'Hallowed Fountain', options: ['W', 'U'], amount: 1 },
    }: {
      onChoose: ManaChoiceProps['onChoose'];
      onDismiss: () => void;
      onCancel: () => void;
      onConfirm?: () => void;
      choice?: ManaChoiceProps['choice'];
    }) {
      const [payOpen, setPayOpen] = useState(true);
      return (
        <>
          {payOpen && (
            <PayCostDialog
              cardName="Swords"
              plan={plan()}
              onConfirm={() => {
                onConfirm();
                setPayOpen(false);
              }}
              onPayByHand={() => setPayOpen(false)}
              onCancel={() => {
                onCancel();
                setPayOpen(false);
              }}
            />
          )}
          <ManaChoiceDialog
            choice={choice}
            remainingCount={1}
            onChoose={onChoose}
            onDismiss={onDismiss}
            onDismissAll={vi.fn()}
          />
        </>
      );
    }

    it('keeps only the cost panel in the DOM, and Escape gives the mana choice back with its picks intact', () => {
      const onChoose = vi.fn();
      const onDismiss = vi.fn();
      const onCancel = vi.fn();
      render(
        <BothSurfaces
          onChoose={onChoose}
          onDismiss={onDismiss}
          onCancel={onCancel}
          choice={{ cardId: '50', cardName: 'Sunken Ruins', options: ['U', 'B'], amount: 2, combination: true, picks: ['U'] }}
        />,
      );

      expect(screen.getByTestId('pay-cost-dialog')).toBeInTheDocument();
      expect(screen.queryByTestId('mana-choice-dialog')).not.toBeInTheDocument();

      fireEvent.keyDown(window, { key: 'Escape' });
      expect(onCancel).toHaveBeenCalledTimes(1);
      expect(onDismiss).not.toHaveBeenCalled();
      expect(screen.queryByTestId('pay-cost-dialog')).not.toBeInTheDocument();
      expect(screen.getByTestId('mana-choice-dialog')).toBeInTheDocument();
      expect(screen.getByTestId('mana-slot-0')).toHaveAttribute('data-color', 'U');

      fireEvent.keyDown(window, { key: 'b' });
      expect(onChoose).toHaveBeenCalledWith('B');
    });

    it('does not deadlock a payment that needs a colour mid-pay: the panel pays, then the colour is asked', () => {
      const onChoose = vi.fn();
      const onConfirm = vi.fn();
      render(<BothSurfaces onChoose={onChoose} onDismiss={vi.fn()} onCancel={vi.fn()} onConfirm={onConfirm} />);

      // The colour choice waits behind the panel instead of blocking the payment.
      expect(screen.queryByTestId('mana-choice-dialog')).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'PayCostDialog.confirm' }));
      expect(onConfirm).toHaveBeenCalledTimes(1);

      // Once the payment closes the panel, the pending colour choice is still answerable.
      expect(screen.queryByTestId('pay-cost-dialog')).not.toBeInTheDocument();
      expect(screen.getByTestId('mana-choice-dialog')).toBeInTheDocument();
      fireEvent.keyDown(window, { key: 'u' });
      expect(onChoose).toHaveBeenCalledWith('U');
    });

    it('keeps the X picker intact when the cost panel closes', () => {
      render(
        <BothSurfaces
          onChoose={vi.fn()}
          onDismiss={vi.fn()}
          onCancel={vi.fn()}
          choice={{
            cardId: '40',
            cardName: 'Any Storage',
            options: ['B', 'G'],
            amount: 3,
            x: { max: 3, available: 3, counterId: 100, combination: true },
          }}
        />,
      );
      fireEvent.keyDown(window, { key: 'Escape' });
      expect(screen.getByTestId('mana-choice-dialog')).toBeInTheDocument();
      expect(screen.getAllByRole('button', { name: 'ManaChoiceDialog.chooseXValue' })).toHaveLength(4);
    });

    it('sends a number key only to the cost panel', () => {
      const onChoose = vi.fn();
      render(<BothSurfaces onChoose={onChoose} onDismiss={vi.fn()} onCancel={vi.fn()} />);
      fireEvent.keyDown(window, { key: '1' });
      expect(onChoose).not.toHaveBeenCalled();
      expect(screen.getByTestId('pay-cost-dialog')).toBeInTheDocument();
    });

    it('gives the mana choice back after Pay by hand', () => {
      render(<BothSurfaces onChoose={vi.fn()} onDismiss={vi.fn()} onCancel={vi.fn()} />);
      fireEvent.click(screen.getByRole('button', { name: 'PayCostDialog.payByHand' }));
      expect(screen.queryByTestId('pay-cost-dialog')).not.toBeInTheDocument();
      expect(screen.getByTestId('mana-choice-dialog')).toBeInTheDocument();
    });

    it('renders neither interactive surface in a read-only view', () => {
      render(
        <GameReadOnlyProvider value>
          <BothSurfaces onChoose={vi.fn()} onDismiss={vi.fn()} onCancel={vi.fn()} />
        </GameReadOnlyProvider>,
      );
      expect(screen.queryByTestId('pay-cost-dialog')).not.toBeInTheDocument();
      expect(screen.queryByTestId('mana-choice-dialog')).not.toBeInTheDocument();
    });
  });
});

describe('PayCostDialog Escape ownership', () => {
  function OverlayEscape() {
    useEffect(() => registerEscape(ESCAPE_OVERLAY, () => true), []);
    return null;
  }

  it('leaves Escape to an open overlay instead of cancelling the payment', () => {
    const onCancel = vi.fn();
    render(
      <>
        <OverlayEscape />
        <PayCostDialog cardName="Swords" plan={plan()} onConfirm={vi.fn()} onCancel={onCancel} />
      </>,
    );

    fireEvent.keyDown(window, { key: 'Escape' });

    expect(onCancel).not.toHaveBeenCalled();
    expect(screen.getByTestId('pay-cost-dialog')).toBeInTheDocument();
  });

  it('leaves Escape to an open MUI dialog', () => {
    const onCancel = vi.fn();
    render(<PayCostDialog cardName="Swords" plan={plan()} onConfirm={vi.fn()} onCancel={onCancel} />);
    const dialog = document.createElement('div');
    dialog.className = 'MuiDialog-root';
    document.body.appendChild(dialog);
    try {
      fireEvent.keyDown(window, { key: 'Escape' });
      expect(onCancel).not.toHaveBeenCalled();
      expect(screen.getByTestId('pay-cost-dialog')).toBeInTheDocument();
    } finally {
      dialog.remove();
    }
  });
});

describe('PayCostDialog alternative cost', () => {
  const opts = { kicker: false, multikicker: false, buyback: false, altCost: true };

  it('offers the alternative cost only when the card has one, unchecked by default', () => {
    const { rerender } = render(
      <PayCostDialog cardName="Force" plan={plan()} kickerOptions={null} onKickerChange={vi.fn()} onConfirm={vi.fn()} onCancel={vi.fn()} />,
    );
    expect(screen.queryByLabelText('PayCostDialog.altCost')).toBeNull();
    rerender(
      <PayCostDialog cardName="Force" plan={plan()} kickerOptions={opts} onKickerChange={vi.fn()} onConfirm={vi.fn()} onCancel={vi.fn()} />,
    );
    expect(screen.getByLabelText('PayCostDialog.altCost')).not.toBeChecked();
    expect(screen.queryByLabelText('PayCostDialog.kick')).toBeNull();
  });

  it('shows the alternative cost the server advertised', () => {
    render(
      <PayCostDialog
        cardName="Force"
        plan={plan()}
        kickerOptions={{ ...opts, altCostLabel: 'Pay 1 life and exile a blue card.' }}
        onKickerChange={vi.fn()}
        onConfirm={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    expect(screen.getByTestId('pay-cost-alt-label')).toHaveTextContent('Pay 1 life and exile a blue card.');
    expect(screen.getByLabelText('PayCostDialog.altCost')).toBeInTheDocument();
  });

  it('reports the choice through onKickerChange', () => {
    const onKickerChange = vi.fn();
    render(
      <PayCostDialog
        cardName="Force"
        plan={plan()}
        kickerOptions={opts}
        kickerChoice={{ kicks: 0, buyback: false }}
        onKickerChange={onKickerChange}
        onConfirm={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByLabelText('PayCostDialog.altCost'));
    expect(onKickerChange).toHaveBeenLastCalledWith({ kicks: 0, buyback: false, altCost: true });
  });

  it('shows when the plan is the alternative cost and when the server refused it', () => {
    render(
      <PayCostDialog
        cardName="Force"
        plan={plan({ altCostPaid: true, cost: '' })}
        kickerOptions={opts}
        altCostRefused
        onKickerChange={vi.fn()}
        onConfirm={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    expect(screen.getByTestId('pay-cost-alt-paid')).toHaveTextContent('PayCostDialog.altCostPaid');
    expect(screen.getByTestId('pay-cost-alt-refused')).toBeInTheDocument();
  });

  describe('restriction refusal', () => {
    const refused = (extra: Partial<GameCommands.PayCostPlan> = {}) => plan({
      status: 'needsChoice',
      pool: { ...NONE, g: 1 },
      spend: { ...NONE, g: 3 },
      restrictedPool: { ...NONE, g: 2 },
      restrictionRefusals: ['2 G from Ancient Ziggurat pay only for creature spells'],
      ...extra,
    });

    it('shows every reason and the override instead of the plain confirm', () => {
      render(
        <PayCostDialog
          cardName="Swords"
          plan={refused({ restrictionRefusals: ['2 G from Ziggurat: creature spells only', '1 R from Cavern: Dragons only'] })}
          onConfirm={vi.fn()}
          onCancel={vi.fn()}
        />,
      );
      expect(screen.getByText('2 G from Ziggurat: creature spells only')).toBeInTheDocument();
      expect(screen.getByText('1 R from Cavern: Dragons only')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'PayCostDialog.overrideRestriction' })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'PayCostDialog.confirm' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'PayCostDialog.confirmAnyway' })).not.toBeInTheDocument();
    });

    it('does not focus the override on open, so a stray Enter cannot send it', () => {
      render(<PayCostDialog cardName="Swords" plan={refused()} onConfirm={vi.fn()} onCancel={vi.fn()} />);
      expect(screen.getByRole('button', { name: 'PayCostDialog.overrideRestriction' })).not.toHaveFocus();
    });

    it('a deliberate click on the override confirms with force', () => {
      const onConfirm = vi.fn();
      render(<PayCostDialog cardName="Swords" plan={refused()} onConfirm={onConfirm} onCancel={vi.fn()} />);
      fireEvent.click(screen.getByRole('button', { name: 'PayCostDialog.overrideRestriction' }));
      expect(onConfirm).toHaveBeenCalledWith({ ...NONE, g: 3 }, 0, true);
    });

    it('cancel sends nothing', () => {
      const onConfirm = vi.fn();
      const onCancel = vi.fn();
      render(<PayCostDialog cardName="Swords" plan={refused()} onConfirm={onConfirm} onCancel={onCancel} />);
      fireEvent.click(screen.getByRole('button', { name: 'PayCostDialog.cancel' }));
      expect(onCancel).toHaveBeenCalled();
      expect(onConfirm).not.toHaveBeenCalled();
    });

    it('lets "+" go up to pool plus restricted pool, no further', () => {
      render(<PayCostDialog cardName="Swords" plan={refused({ spend: { ...NONE, g: 1 } })} onConfirm={vi.fn()} onCancel={vi.fn()} />);
      const more = () => screen.getAllByRole('button', { name: 'PayCostDialog.increase' })[4];
      fireEvent.click(more());
      fireEvent.click(more());
      expect(screen.getByLabelText('PayCostDialog.spend G')).toHaveTextContent('3');
      expect(more()).toBeDisabled();
    });

    it('goes back to the plain confirm when the spend is lowered to the pool', () => {
      const onConfirm = vi.fn();
      render(<PayCostDialog cardName="Swords" plan={refused()} onConfirm={onConfirm} onCancel={vi.fn()} />);
      fireEvent.click(screen.getAllByRole('button', { name: 'PayCostDialog.decrease' })[4]);
      fireEvent.click(screen.getAllByRole('button', { name: 'PayCostDialog.decrease' })[4]);
      expect(screen.queryByRole('button', { name: 'PayCostDialog.overrideRestriction' })).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'PayCostDialog.confirmAnyway' }));
      expect(onConfirm).toHaveBeenCalledWith({ ...NONE, g: 1 }, 0);
    });

    it('without refusals behaves as before', () => {
      const onConfirm = vi.fn();
      render(<PayCostDialog cardName="Swords" plan={plan()} onConfirm={onConfirm} onCancel={vi.fn()} />);
      expect(screen.getByRole('button', { name: 'PayCostDialog.confirm' })).toHaveFocus();
      fireEvent.click(screen.getByRole('button', { name: 'PayCostDialog.confirm' }));
      expect(onConfirm).toHaveBeenCalledWith({ ...NONE, w: 1, g: 2 }, 0);
    });

    it('allows confirming a forced 0-mana alternative cost', () => {
      const onConfirm = vi.fn();
      render(
        <PayCostDialog
          cardName="Fierce Guardianship"
          plan={plan({ status: 'forced', cost: '0', baseCost: '2 U', altCostPaid: true, spend: NONE, life: 0 })}
          onConfirm={onConfirm}
          onCancel={vi.fn()}
        />,
      );
      const btn = screen.getByRole('button', { name: 'PayCostDialog.confirm' });
      expect(btn).toBeEnabled();
      fireEvent.click(btn);
      expect(onConfirm).toHaveBeenCalledWith(NONE, 0);
    });
  });
});
