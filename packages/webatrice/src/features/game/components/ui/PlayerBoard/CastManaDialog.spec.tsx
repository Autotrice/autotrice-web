import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { GameCommands } from '@autotrice/sockatrice';
import CastManaDialog from './CastManaDialog';
import { EMPTY_MANA_POOL, type ManaPool } from './manaPayment';

const pool = (overrides: Partial<ManaPool> = {}): ManaPool => ({ ...EMPTY_MANA_POOL, ...overrides });

describe('CastManaDialog', () => {
  it('shows insufficient status and allows Cast anyway (Free) override or Cancel', () => {
    const onPayAndCast = vi.fn();
    const onCastFree = vi.fn();
    const onCancel = vi.fn();

    render(
      <CastManaDialog
        cardName="Wrath of God"
        faces={[{ label: 'Wrath of God', manaCost: '{2}{W}{W}', isLand: false }]}
        commanderTax={0}
        pool={pool({ W: 1, G: 2 })}
        onPayAndCast={onPayAndCast}
        onCastFree={onCastFree}
        onCancel={onCancel}
      />,
    );

    expect(screen.getByRole('status')).toHaveTextContent('CastManaDialog.insufficientMissingColors');
    fireEvent.click(screen.getByRole('button', { name: 'CastManaDialog.castFree' }));
    expect(onCastFree).toHaveBeenCalledOnce();
    expect(onPayAndCast).not.toHaveBeenCalled();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onCancel).toHaveBeenCalledOnce();
  });

  it('renders the shared cost panel and keeps the manual fallback inside it', () => {
    const onCastFree = vi.fn();

    render(
      <CastManaDialog
        cardName="Wrath of God"
        faces={[{ label: 'Wrath of God', manaCost: '{2}{W}{W}', isLand: false }]}
        commanderTax={0}
        pool={pool({ W: 2 })}
        onPayAndCast={vi.fn()}
        onCastFree={onCastFree}
        onCancel={vi.fn()}
      />,
    );

    const panel = screen.getByTestId('cast-mana-dialog');
    expect(panel).toHaveAttribute('data-cost-panel');
    fireEvent.click(within(panel).getByRole('button', { name: 'CastManaDialog.castFree' }));
    expect(onCastFree).toHaveBeenCalledOnce();
  });

  it('lets the player choose which mana to spend when generic payment is ambiguous', () => {
    const onPayAndCast = vi.fn();

    render(
      <CastManaDialog
        cardName="Cultivate"
        faces={[{ label: 'Cultivate', manaCost: '{2}{G}', isLand: false }]}
        commanderTax={0}
        pool={pool({ G: 2, W: 1, U: 1 })}
        onPayAndCast={onPayAndCast}
        onCastFree={vi.fn()}
        onCancel={vi.fn()}
      />,
    );

    // Default suggested spend is valid (3 mana total including >= 1 G)
    expect(screen.getByRole('status')).toHaveTextContent('CastManaDialog.ready');

    // Adjust to specifically spend G:1, W:1, U:1 (buttons ordered [W, U, B, R, G, C])
    const decButtons = screen.getAllByRole('button', { name: 'CastManaDialog.decrease' });
    const incButtons = screen.getAllByRole('button', { name: 'CastManaDialog.increase' });

    // Drain W, U, G to 0 then build exact { G: 1, W: 1, U: 1 }
    for (let i = 0; i < 3; i++) {
      fireEvent.click(decButtons[0]); // W
      fireEvent.click(decButtons[1]); // U
      fireEvent.click(decButtons[4]); // G
    }
    fireEvent.click(incButtons[4]); // G = 1
    fireEvent.click(incButtons[0]); // W = 1
    fireEvent.click(incButtons[1]); // U = 1

    expect(screen.getByRole('status')).toHaveTextContent('CastManaDialog.ready');
    fireEvent.click(screen.getByRole('button', { name: 'CastManaDialog.payAndCast' }));
    expect(onPayAndCast).toHaveBeenCalledWith(pool({ G: 1, W: 1, U: 1 }), 0);
  });

  it('updates live when pool changes after tapping lands', () => {
    const onPayAndCast = vi.fn();
    const { rerender } = render(
      <CastManaDialog
        cardName="Cultivate"
        faces={[{ label: 'Cultivate', manaCost: '{2}{G}', isLand: false }]}
        commanderTax={0}
        pool={pool({ G: 1 })}
        onPayAndCast={onPayAndCast}
        onCastFree={vi.fn()}
        onCancel={vi.fn()}
      />,
    );

    expect(screen.getByRole('status')).toHaveTextContent('CastManaDialog.insufficientShortfall');

    rerender(
      <CastManaDialog
        cardName="Cultivate"
        faces={[{ label: 'Cultivate', manaCost: '{2}{G}', isLand: false }]}
        commanderTax={0}
        pool={pool({ G: 3 })}
        onPayAndCast={onPayAndCast}
        onCastFree={vi.fn()}
        onCancel={vi.fn()}
      />,
    );

    expect(screen.getByRole('status')).toHaveTextContent('CastManaDialog.ready');
    fireEvent.click(screen.getByRole('button', { name: 'CastManaDialog.payAndCast' }));
    expect(onPayAndCast).toHaveBeenCalledWith(pool({ G: 3 }), 0);
  });

  it('lets the user switch to the land face on a modal DFC', () => {
    const onPayAndCast = vi.fn();

    render(
      <CastManaDialog
        cardName="Bala Ged Recovery"
        faces={[
          { label: 'Bala Ged Recovery', manaCost: '{2}{G}', isLand: false },
          { label: 'Bala Ged Sanctuary', manaCost: '', isLand: true },
        ]}
        commanderTax={0}
        pool={pool()}
        onPayAndCast={onPayAndCast}
        onCastFree={vi.fn()}
        onCancel={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Bala Ged Sanctuary/ }));
    expect(screen.getByRole('status')).toHaveTextContent('CastManaDialog.landFaceReady');
    fireEvent.click(screen.getByRole('button', { name: 'CastManaDialog.playLand' }));
    expect(onPayAndCast).toHaveBeenCalledWith(EMPTY_MANA_POOL, 0, {
      label: 'Bala Ged Sanctuary',
      manaCost: '',
      isLand: true,
    });
  });

  it('plays the chosen land face through onPlayLand when given, paying nothing (I-006)', () => {
    const onPayAndCast = vi.fn();
    const onPlayLand = vi.fn();
    const land = { label: 'Bala Ged Sanctuary', manaCost: '', isLand: true };

    render(
      <CastManaDialog
        cardName="Bala Ged Recovery"
        faces={[{ label: 'Bala Ged Recovery', manaCost: '{2}{G}', isLand: false }, land]}
        commanderTax={0}
        pool={pool()}
        onPayAndCast={onPayAndCast}
        onCastFree={vi.fn()}
        onPlayLand={onPlayLand}
        onCancel={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Bala Ged Sanctuary/ }));
    fireEvent.click(screen.getByRole('button', { name: 'CastManaDialog.playLand' }));
    expect(onPlayLand).toHaveBeenCalledWith(land);
    expect(onPayAndCast).not.toHaveBeenCalled();
  });

  it('preserves manual partial spend across unrelated re-renders and submits reduced payment when insufficient', () => {
    const onPayAndCast = vi.fn();
    const { rerender } = render(
      <CastManaDialog
        cardName="Hungering Puppetbeast"
        faces={[{ label: 'Hungering Puppetbeast', manaCost: '3RG', isLand: false }]}
        commanderTax={0}
        pool={pool({ G: 2, W: 1 })}
        availableLife={40}
        onPayAndCast={onPayAndCast}
        onCastFree={vi.fn()}
        onCancel={vi.fn()}
      />,
    );

    expect(screen.getByRole('status')).toHaveTextContent('CastManaDialog.insufficientMissingColors');

    // Reduce G spend by 1 so the user explicitly chooses W:1, G:1 instead of the default W:1, G:2
    const decButtons = screen.getAllByRole('button', { name: 'CastManaDialog.decrease' });
    fireEvent.click(decButtons[4]); // G

    // Simulate an unrelated counter update (life changes, pool object recreated with identical values)
    rerender(
      <CastManaDialog
        cardName="Hungering Puppetbeast"
        faces={[{ label: 'Hungering Puppetbeast', manaCost: '3RG', isLand: false }]}
        commanderTax={0}
        pool={pool({ G: 2, W: 1 })}
        availableLife={38}
        onPayAndCast={onPayAndCast}
        onCastFree={vi.fn()}
        onCancel={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'CastManaDialog.payReducedAndCast' }));
    expect(onPayAndCast).toHaveBeenCalledWith(pool({ W: 1, G: 1 }), 0);
  });

  it('offers alternative cost (Overload) with repricing and submits altCost choice', () => {
    const onPayAndCast = vi.fn();

    render(
      <CastManaDialog
        cardName="Cyclonic Rift"
        faces={[{ label: 'Cyclonic Rift', manaCost: '{1}{U}', isLand: false }]}
        commanderTax={0}
        pool={pool({ U: 1, G: 6 })}
        kickerOptions={{ kicker: false, multikicker: false, buyback: false, altCost: true, altCostLabel: 'Alternative cost: 6 U' }}
        kickerManaCosts={{ altCost: '6 U' }}
        onPayAndCast={onPayAndCast}
        onCastFree={vi.fn()}
        onCancel={vi.fn()}
      />,
    );

    expect(screen.getByTestId('cast-mana-alt-label')).toHaveTextContent('Alternative cost: 6 U');
    fireEvent.click(screen.getByLabelText('PayCostDialog.altCost'));
    expect(screen.getByRole('status')).toHaveTextContent('CastManaDialog.ready');

    fireEvent.click(screen.getByRole('button', { name: 'CastManaDialog.payAndCast' }));
    expect(onPayAndCast).toHaveBeenCalledWith(
      pool({ U: 1, G: 6 }),
      0,
      undefined,
      { kicks: 0, buyback: false, altCost: true },
      false,
    );
  });

  it('offers kicker/multikicker/buyback controls, reprices with kicker cost, and flags non-mana costs for server pay', () => {
    const onPayAndCast = vi.fn();

    const { rerender } = render(
      <CastManaDialog
        cardName="Maddening Cacophony"
        faces={[{ label: 'Maddening Cacophony', manaCost: '{1}{U}', isLand: false }]}
        commanderTax={0}
        pool={pool({ U: 2, W: 4 })}
        kickerOptions={{ kicker: true, multikicker: false, buyback: false }}
        kickerManaCosts={{ kicker: '{3}{U}' }}
        onPayAndCast={onPayAndCast}
        onCastFree={vi.fn()}
        onCancel={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByLabelText('PayCostDialog.kick'));
    expect(screen.getByRole('status')).toHaveTextContent('CastManaDialog.ready');
    fireEvent.click(screen.getByRole('button', { name: 'CastManaDialog.payAndCast' }));
    expect(onPayAndCast).toHaveBeenLastCalledWith(
      pool({ U: 2, W: 4 }),
      0,
      undefined,
      { kicks: 1, buyback: false },
      false,
    );

    rerender(
      <CastManaDialog
        cardName="Force of Will"
        faces={[{ label: 'Force of Will', manaCost: '{3}{U}{U}', isLand: false }]}
        commanderTax={0}
        pool={pool()}
        kickerOptions={{
          kicker: false,
          multikicker: false,
          buyback: false,
          altCost: true,
          altCostLabel: 'Pay 1 life and exile a blue card.',
        }}
        kickerManaCosts={{}}
        onPayAndCast={onPayAndCast}
        onCastFree={vi.fn()}
        onCancel={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByLabelText('PayCostDialog.altCost'));
    fireEvent.click(screen.getByRole('button', { name: 'CastManaDialog.payAndCast' }));
    expect(onPayAndCast).toHaveBeenLastCalledWith(
      EMPTY_MANA_POOL,
      0,
      undefined,
      { kicks: 0, buyback: false, altCost: true },
      true,
    );
  });

  it('never previews the previous face\'s kicker or X for the face just picked', () => {
    const onPreviewChange = vi.fn();
    render(
      <CastManaDialog
        cardName="Alpha // Beta"
        faces={[
          { label: 'Alpha', manaCost: '{X}{U}', isLand: false },
          { label: 'Beta', manaCost: '{X}{R}', isLand: false },
        ]}
        commanderTax={0}
        pool={pool({ U: 2, R: 2 })}
        kickerOptions={{ kicker: true, multikicker: false, buyback: false }}
        kickerManaCosts={{ kicker: '{1}' }}
        onPreviewChange={onPreviewChange}
        onPayAndCast={vi.fn()}
        onCastFree={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    const first = onPreviewChange.mock.calls[0][0];
    fireEvent.click(screen.getByLabelText('PayCostDialog.kick'));
    fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '2' } });
    expect(onPreviewChange.mock.lastCall![0]).toMatchObject({ x: 2, kickerChoice: { kicks: 1 } });
    onPreviewChange.mockClear();

    fireEvent.click(screen.getByRole('button', { name: /Beta/ }));

    expect(onPreviewChange).toHaveBeenCalledTimes(1);
    expect(onPreviewChange.mock.lastCall![0]).toMatchObject({ x: first.x, kickerChoice: first.kickerChoice });
    expect(onPreviewChange.mock.lastCall![0].activeFace).toBe('Beta');
  });

  it('renders serverPlan cost reduction, base cost, adjustments, and submits server-approved spend', () => {
    const onPayAndCast = vi.fn();

    render(
      <CastManaDialog
        cardName="Cultivate"
        faces={[{ label: 'Cultivate', manaCost: '{2}{G}', isLand: false }]}
        commanderTax={0}
        pool={pool({ G: 1, U: 1 })}
        serverPlan={{
          status: 'forced',
          paid: false,
          cost: '1 G',
          baseCost: '2 G',
          commanderTax: 0,
          pool: { w: 0, u: 1, b: 0, r: 0, g: 1, c: 0 },
          spend: { w: 0, u: 1, b: 0, r: 0, g: 1, c: 0 },
          life: 0,
          shortfall: 0,
          reasons: [],
          issues: [],
          sources: [],
          needsTap: false,
          adjustments: [{ cardId: 90, cardName: 'Emerald Medallion', raise: false }],
        }}
        onPayAndCast={onPayAndCast}
        onCastFree={vi.fn()}
        onCancel={vi.fn()}
      />,
    );

    expect(screen.getByRole('status')).toHaveTextContent('CastManaDialog.ready');
    expect(screen.getByTestId('cast-mana-base-cost')).toBeInTheDocument();
    expect(screen.getByTestId('cast-mana-adjustments')).toHaveTextContent('CastManaDialog.reducedBy');

    fireEvent.click(screen.getByRole('button', { name: 'CastManaDialog.payAndCast' }));
    expect(onPayAndCast).toHaveBeenCalledWith(pool({ G: 1, U: 1 }), 0);
  });

  it('accepts an X value for X spells, notifies preview listener, and passes x to onPayAndCast', () => {
    const onPayAndCast = vi.fn();
    const onServerXChange = vi.fn();

    render(
      <CastManaDialog
        cardName="Goldvein Hydra"
        faces={[{ label: 'Goldvein Hydra', manaCost: '{X}{G}', isLand: false }]}
        commanderTax={0}
        pool={pool({ G: 1, U: 4 })}
        onServerXChange={onServerXChange}
        onPayAndCast={onPayAndCast}
        onCastFree={vi.fn()}
        onCancel={vi.fn()}
      />,
    );

    fireEvent.change(screen.getByLabelText('CastManaDialog.xLabel'), { target: { value: '4' } });
    expect(onServerXChange).toHaveBeenCalledWith(4);
    expect(screen.getByRole('status')).toHaveTextContent('CastManaDialog.readyWithX');

    fireEvent.click(screen.getByRole('button', { name: 'CastManaDialog.payAndCast' }));
    expect(onPayAndCast).toHaveBeenCalledWith(pool({ G: 1, U: 4 }), 0, undefined, undefined, undefined, 4);
  });

  it('falls back to client-planned spend when serverPlan status is needsChoice with all-zero spend', () => {
    const onPayAndCast = vi.fn();

    render(
      <CastManaDialog
        cardName="Fierce Guardianship"
        faces={[{ label: 'Fierce Guardianship', manaCost: '{2}{U}', isLand: false }]}
        commanderTax={0}
        pool={pool({ U: 1, W: 1, G: 1 })}
        serverPlan={{
          status: 'needsChoice',
          paid: false,
          cost: '1 U',
          baseCost: '2 U',
          commanderTax: 0,
          pool: { w: 1, u: 1, b: 0, r: 0, g: 1, c: 0 },
          spend: { w: 0, u: 0, b: 0, r: 0, g: 0, c: 0 },
          life: 0,
          shortfall: 0,
          reasons: [],
          issues: [],
          sources: [],
          needsTap: false,
          adjustments: [{ cardId: 90, cardName: 'Goblin Electromancer', raise: false }],
        }}
        onPayAndCast={onPayAndCast}
        onCastFree={vi.fn()}
        onCancel={vi.fn()}
      />,
    );

    expect(screen.getByRole('status')).toHaveTextContent('CastManaDialog.ready');
    expect(screen.getByTestId('cast-mana-adjustments')).toHaveTextContent('CastManaDialog.reducedBy');

    fireEvent.click(screen.getByRole('button', { name: 'CastManaDialog.payAndCast' }));
    expect(onPayAndCast).toHaveBeenCalledOnce();
    const [submittedSpend, submittedLife] = onPayAndCast.mock.calls[0] as [ManaPool, number];
    expect(submittedLife).toBe(0);
    expect(submittedSpend.U).toBe(1);
    expect(submittedSpend.W + submittedSpend.U + submittedSpend.B + submittedSpend.R + submittedSpend.G + submittedSpend.C).toBe(2);
  });

  describe('symbols with a choice in the cost the server sends', () => {
    const renderWithCost = (cost: string, baseCost: string, mana: ManaPool) => {
      const onPayAndCast = vi.fn();
      const wire = { w: mana.W, u: mana.U, b: mana.B, r: mana.R, g: mana.G, c: mana.C };
      render(
        <CastManaDialog
          cardName="Reduced Spell"
          faces={[{ label: 'Reduced Spell', manaCost: '{4}{B}{B/P}', isLand: false }]}
          commanderTax={0}
          pool={mana}
          availableLife={40}
          serverPlan={{
            status: 'needsChoice',
            paid: false,
            cost,
            baseCost,
            commanderTax: 0,
            pool: wire,
            spend: { w: 0, u: 0, b: 0, r: 0, g: 0, c: 0 },
            life: 2,
            shortfall: 0,
            reasons: [],
            issues: [],
            sources: [],
            needsTap: false,
            adjustments: [{ cardId: 90, cardName: 'Reducer', raise: false }],
          }}
          onPayAndCast={onPayAndCast}
          onCastFree={vi.fn()}
          onCancel={vi.fn()}
        />,
      );
      return onPayAndCast;
    };

    it('counts the life paid for a Phyrexian symbol towards the cost', () => {
      const mana = pool({ W: 1, B: 1, R: 1, C: 1 });
      const onPayAndCast = renderWithCost('3 B BP', '4 B BP', mana);

      expect(screen.getByTestId('cast-mana-life')).toBeInTheDocument();
      expect(screen.getByRole('status')).toHaveTextContent('CastManaDialog.ready');
      fireEvent.click(screen.getByRole('button', { name: 'CastManaDialog.payAndCast' }));
      expect(onPayAndCast.mock.calls[0].slice(0, 2)).toEqual([mana, 2]);
    });

    it('counts it for a hybrid Phyrexian symbol with the P written first', () => {
      const mana = pool({ R: 1, G: 1, W: 1 });
      const onPayAndCast = renderWithCost('1 R PRG G', '2 R PRG G', mana);

      fireEvent.click(screen.getByRole('button', { name: 'CastManaDialog.payAndCast' }));
      expect(onPayAndCast.mock.calls[0].slice(0, 2)).toEqual([mana, 2]);
    });

    it('reads a hybrid symbol as one mana', () => {
      renderWithCost('1 WU', '2 WU', pool({ U: 1, R: 1 }));

      expect(screen.getByRole('button', { name: 'CastManaDialog.payAndCast' })).toBeInTheDocument();
    });
  });

  it('preserves typed X when submitting reduced payment with insufficient mana', () => {
    const onPayAndCast = vi.fn();

    render(
      <CastManaDialog
        cardName="Goldvein Hydra"
        faces={[{ label: 'Goldvein Hydra', manaCost: '{X}{G}', isLand: false }]}
        commanderTax={0}
        pool={pool({ G: 1, U: 1 })}
        onPayAndCast={onPayAndCast}
        onCastFree={vi.fn()}
        onCancel={vi.fn()}
      />,
    );

    fireEvent.change(screen.getByLabelText('CastManaDialog.xLabel'), { target: { value: '3' } });
    fireEvent.click(screen.getByRole('button', { name: 'CastManaDialog.payReducedAndCast' }));
    expect(onPayAndCast).toHaveBeenCalledWith(pool({ G: 1, U: 1 }), 0, undefined, undefined, undefined, 3);
  });

  it('ignores stale serverPlan xPaid when serverX has changed while keeping adjustments visible', () => {
    const onPayAndCast = vi.fn();

    render(
      <CastManaDialog
        cardName="Goldvein Hydra"
        faces={[{ label: 'Goldvein Hydra', manaCost: '{X}{G}', isLand: false }]}
        commanderTax={0}
        pool={pool({ G: 1, U: 4 })}
        serverX={4}
        serverPlan={{
          status: 'forced',
          paid: false,
          cost: '2 G',
          baseCost: '2 G',
          commanderTax: 0,
          xPaid: 2,
          pool: { w: 0, u: 4, b: 0, r: 0, g: 1, c: 0 },
          spend: { w: 0, u: 2, b: 0, r: 0, g: 1, c: 0 },
          life: 0,
          shortfall: 0,
          reasons: [],
          issues: [],
          sources: [],
          needsTap: false,
          adjustments: [{ cardId: 91, cardName: 'Gargos, Vicious Watcher', raise: false }],
        }}
        onPayAndCast={onPayAndCast}
        onCastFree={vi.fn()}
        onCancel={vi.fn()}
      />,
    );

    expect(screen.getByTestId('cast-mana-adjustments')).toHaveTextContent('CastManaDialog.reducedBy');
    expect(screen.getByRole('status')).toHaveTextContent('CastManaDialog.readyWithX');

    fireEvent.click(screen.getByRole('button', { name: 'CastManaDialog.payAndCast' }));
    expect(onPayAndCast).toHaveBeenCalledWith(pool({ G: 1, U: 4 }), 0, undefined, undefined, undefined, 4);
  });

  describe('auto-tap', () => {
    const autoTapServerPlan = (
      autoTap: GameCommands.PayCostAutoTapPlan,
      overrides: Partial<GameCommands.PayCostPlan> = {},
    ): GameCommands.PayCostPlan => ({
      status: 'insufficient',
      paid: false,
      cost: '2 G',
      baseCost: '2 G',
      commanderTax: 0,
      pool: { w: 0, u: 0, b: 0, r: 0, g: 0, c: 0 },
      spend: { w: 0, u: 0, b: 0, r: 0, g: 0, c: 0 },
      life: 0,
      shortfall: 3,
      reasons: ['short:G'],
      issues: [],
      sources: [],
      needsTap: false,
      adjustments: [],
      autoTap,
      ...overrides,
    });

    it('renders CostPanelAutoTap and invokes onAutoTapAndCast when clicking Auto-tap & Cast', () => {
      const onAutoTapAndCast = vi.fn();
      const autoTap: GameCommands.PayCostAutoTapPlan = {
        feasible: true,
        steps: [
          { cardId: 101, cardName: 'Forest', abilityIndex: 0, choice: [], produced: 'G', lifeLoss: 0, restricted: false },
          { cardId: 102, cardName: 'Plains', abilityIndex: 0, choice: [], produced: 'W', lifeLoss: 0, restricted: false },
        ],
        spend: { w: 1, u: 0, b: 0, r: 0, g: 1, c: 0 },
        life: 0,
        tapLifeLoss: 0,
        excess: { w: 0, u: 0, b: 0, r: 0, g: 0, c: 0 },
        warnings: [],
        hasManualOnlySources: false,
      };

      render(
        <CastManaDialog
          cardName="Cultivate"
          faces={[{ label: 'Cultivate', manaCost: '{2}{G}', isLand: false }]}
          commanderTax={0}
          pool={pool()}
          serverPlan={autoTapServerPlan(autoTap)}
          autoTapEnabled
          onAutoTapAndCast={onAutoTapAndCast}
          onPayAndCast={vi.fn()}
          onCastFree={vi.fn()}
          onCancel={vi.fn()}
        />,
      );

      const section = screen.getByTestId('cost-panel-auto-tap');
      expect(section).toHaveTextContent('Forest');
      expect(section).toHaveTextContent('Plains');
      const btn = screen.getByTestId('cast-mana-auto-tap');
      expect(btn).toHaveTextContent('CastManaDialog.autoTapAndCast');
      expect(btn.className).toContain('bg-accent');
      fireEvent.click(btn);
      expect(onAutoTapAndCast).toHaveBeenCalledWith(autoTap, undefined, undefined, null);
    });

    it('lets the user exclude a card and reset exclusions', () => {
      const onToggleExcludeSource = vi.fn();
      const onClearExcludedSources = vi.fn();
      const autoTap: GameCommands.PayCostAutoTapPlan = {
        feasible: true,
        steps: [
          { cardId: 101, cardName: 'Forest', abilityIndex: 0, choice: [], produced: 'G', lifeLoss: 0, restricted: false },
        ],
        spend: { w: 0, u: 0, b: 0, r: 0, g: 1, c: 0 },
        life: 0,
        tapLifeLoss: 0,
        excess: { w: 0, u: 0, b: 0, r: 0, g: 0, c: 0 },
        warnings: [],
        hasManualOnlySources: false,
      };

      render(
        <CastManaDialog
          cardName="Llanowar Elves"
          faces={[{ label: 'Llanowar Elves', manaCost: '{G}', isLand: false }]}
          commanderTax={0}
          pool={pool()}
          serverPlan={autoTapServerPlan(autoTap)}
          autoTapEnabled
          excludedSourceIds={[202]}
          onToggleExcludeSource={onToggleExcludeSource}
          onClearExcludedSources={onClearExcludedSources}
          onAutoTapAndCast={vi.fn()}
          onPayAndCast={vi.fn()}
          onCastFree={vi.fn()}
          onCancel={vi.fn()}
        />,
      );

      fireEvent.click(screen.getByTestId('auto-tap-exclude-101'));
      expect(onToggleExcludeSource).toHaveBeenCalledWith(101);

      const excludedBar = screen.getByTestId('cost-panel-auto-tap-excluded');
      expect(excludedBar).toHaveTextContent('CastManaDialog.autoTapExcludedHint');
      fireEvent.click(within(excludedBar).getByRole('button', { name: 'CastManaDialog.autoTapClearExcluded' }));
      expect(onClearExcludedSources).toHaveBeenCalledOnce();
    });

    it('renders amber warning styling for painlands and manual-only source hints', () => {
      const painPlan: GameCommands.PayCostAutoTapPlan = {
        feasible: true,
        steps: [
          { cardId: 105, cardName: 'Llanowar Wastes', abilityIndex: 1, choice: ['G'], produced: 'G', lifeLoss: 1, restricted: false },
        ],
        spend: { w: 0, u: 0, b: 0, r: 0, g: 1, c: 0 },
        life: 0,
        tapLifeLoss: 1,
        excess: { w: 0, u: 0, b: 0, r: 0, g: 0, c: 0 },
        warnings: ['Tapping Llanowar Wastes deals 1 damage'],
        hasManualOnlySources: false,
      };

      const { rerender } = render(
        <CastManaDialog
          cardName="Llanowar Elves"
          faces={[{ label: 'Llanowar Elves', manaCost: '{G}', isLand: false }]}
          commanderTax={0}
          pool={pool()}
          serverPlan={autoTapServerPlan(painPlan)}
          autoTapEnabled
          onAutoTapAndCast={vi.fn()}
          onPayAndCast={vi.fn()}
          onCastFree={vi.fn()}
          onCancel={vi.fn()}
        />,
      );

      expect(screen.getByTestId('cost-panel-auto-tap-warnings')).toHaveTextContent('Tapping Llanowar Wastes deals 1 damage');
      expect(screen.getByTestId('cast-mana-auto-tap').className).toContain('border-amber-400');

      const manualOnlyPlan: GameCommands.PayCostAutoTapPlan = {
        feasible: false,
        steps: [],
        spend: { w: 0, u: 0, b: 0, r: 0, g: 0, c: 0 },
        life: 0,
        tapLifeLoss: 0,
        excess: { w: 0, u: 0, b: 0, r: 0, g: 0, c: 0 },
        warnings: [],
        hasManualOnlySources: true,
      };

      rerender(
        <CastManaDialog
          cardName="Llanowar Elves"
          faces={[{ label: 'Llanowar Elves', manaCost: '{G}', isLand: false }]}
          commanderTax={0}
          pool={pool()}
          serverPlan={autoTapServerPlan(manualOnlyPlan)}
          autoTapEnabled
          onAutoTapAndCast={vi.fn()}
          onPayAndCast={vi.fn()}
          onCastFree={vi.fn()}
          onCancel={vi.fn()}
        />,
      );

      expect(screen.queryByTestId('cast-mana-auto-tap')).not.toBeInTheDocument();
      expect(screen.getByTestId('cost-panel-auto-tap-manual-hint')).toHaveTextContent('CastManaDialog.autoTapManualHint');
    });

    it('hides Auto-tap & Cast until X is set and matches serverPlan.xPaid', () => {
      const autoTap: GameCommands.PayCostAutoTapPlan = {
        feasible: true,
        steps: [
          { cardId: 101, cardName: 'Forest', abilityIndex: 0, choice: [], produced: 'G', lifeLoss: 0, restricted: false },
        ],
        spend: { w: 0, u: 0, b: 0, r: 0, g: 1, c: 0 },
        life: 0,
        tapLifeLoss: 0,
        excess: { w: 0, u: 0, b: 0, r: 0, g: 0, c: 0 },
        warnings: [],
        hasManualOnlySources: false,
      };
      const onAutoTapAndCast = vi.fn();
      const { rerender } = render(
        <CastManaDialog
          cardName="Green Sun"
          faces={[{ label: 'Green Sun', manaCost: '{X}{G}', isLand: false }]}
          commanderTax={0}
          pool={pool()}
          serverPlan={autoTapServerPlan(autoTap, { cost: 'X G', baseCost: 'X G' })}
          serverX={null}
          autoTapEnabled
          onAutoTapAndCast={onAutoTapAndCast}
          onPayAndCast={vi.fn()}
          onCastFree={vi.fn()}
          onCancel={vi.fn()}
        />,
      );

      expect(screen.queryByTestId('cast-mana-auto-tap')).not.toBeInTheDocument();

      rerender(
        <CastManaDialog
          cardName="Green Sun"
          faces={[{ label: 'Green Sun', manaCost: '{X}{G}', isLand: false }]}
          commanderTax={0}
          pool={pool()}
          serverPlan={autoTapServerPlan(autoTap, { cost: '1 G', baseCost: 'X G', xPaid: 1 })}
          serverX={2}
          autoTapEnabled
          onAutoTapAndCast={onAutoTapAndCast}
          onPayAndCast={vi.fn()}
          onCastFree={vi.fn()}
          onCancel={vi.fn()}
        />,
      );

      expect(screen.queryByTestId('cast-mana-auto-tap')).not.toBeInTheDocument();

      // First verify initial render with X=2 and matching xPaid=2 shows Auto-tap & Cast and calls with x=2.
      rerender(
        <CastManaDialog
          cardName="Green Sun"
          faces={[{ label: 'Green Sun', manaCost: '{X}{G}', isLand: false }]}
          commanderTax={0}
          pool={pool()}
          serverPlan={autoTapServerPlan(autoTap, { cost: '2 G', baseCost: 'X G', xPaid: 2 })}
          serverX={2}
          autoTapEnabled
          onAutoTapAndCast={onAutoTapAndCast}
          onPayAndCast={vi.fn()}
          onCastFree={vi.fn()}
          onCancel={vi.fn()}
        />,
      );

      fireEvent.click(screen.getByTestId('cast-mana-auto-tap'));
      expect(onAutoTapAndCast).toHaveBeenCalledWith(autoTap, undefined, undefined, 2);
    });

    it('keeps excluded Reset visible when stale and shows warnings on infeasible plans', () => {
      const autoTap: GameCommands.PayCostAutoTapPlan = {
        feasible: true,
        steps: [
          { cardId: 101, cardName: 'Forest', abilityIndex: 0, choice: [], produced: 'G', lifeLoss: 0, restricted: false },
        ],
        spend: { w: 0, u: 0, b: 0, r: 0, g: 1, c: 0 },
        life: 0,
        tapLifeLoss: 0,
        excess: { w: 0, u: 0, b: 0, r: 0, g: 0, c: 0 },
        warnings: [],
        hasManualOnlySources: false,
      };
      const { rerender } = render(
        <CastManaDialog
          cardName="Cultivate"
          faces={[{ label: 'Cultivate', manaCost: '{2}{G}', isLand: false }]}
          commanderTax={0}
          pool={pool()}
          serverPlan={autoTapServerPlan(autoTap)}
          autoTapEnabled
          autoTapStale
          excludedSourceIds={[202]}
          onClearExcludedSources={vi.fn()}
          onAutoTapAndCast={vi.fn()}
          onPayAndCast={vi.fn()}
          onCastFree={vi.fn()}
          onCancel={vi.fn()}
        />,
      );

      expect(screen.queryByTestId('cast-mana-auto-tap')).not.toBeInTheDocument();
      expect(screen.getByTestId('cost-panel-auto-tap-excluded')).toBeInTheDocument();

      rerender(
        <CastManaDialog
          cardName="Cultivate"
          faces={[{ label: 'Cultivate', manaCost: '{2}{G}', isLand: false }]}
          commanderTax={0}
          pool={pool()}
          serverPlan={autoTapServerPlan({
            feasible: false,
            steps: [],
            spend: { w: 0, u: 0, b: 0, r: 0, g: 0, c: 0 },
            life: 0,
            tapLifeLoss: 0,
            excess: { w: 0, u: 0, b: 0, r: 0, g: 0, c: 0 },
            warnings: ['Life payment blocked'],
            hasManualOnlySources: false,
          })}
          autoTapEnabled
          onAutoTapAndCast={vi.fn()}
          onPayAndCast={vi.fn()}
          onCastFree={vi.fn()}
          onCancel={vi.fn()}
        />,
      );

      expect(screen.getByTestId('cost-panel-auto-tap-warnings')).toHaveTextContent('Life payment blocked');
    });

    it('clears auto-tap steps and sends isLandFace when switching to an MDFC land face', () => {
      const onPreviewChange = vi.fn();
      const onAutoTapStepsChange = vi.fn();
      const autoTap: GameCommands.PayCostAutoTapPlan = {
        feasible: true,
        steps: [
          { cardId: 101, cardName: 'Forest', abilityIndex: 0, choice: [], produced: 'G', lifeLoss: 0, restricted: false },
        ],
        spend: { w: 0, u: 0, b: 0, r: 0, g: 1, c: 0 },
        life: 0,
        tapLifeLoss: 0,
        excess: { w: 0, u: 0, b: 0, r: 0, g: 0, c: 0 },
        warnings: [],
        hasManualOnlySources: false,
      };
      render(
        <CastManaDialog
          cardName="Agadeem's Awakening // Agadeem, the Undercrypt"
          faces={[
            { label: 'Agadeem\'s Awakening', manaCost: '{2}{G}', isLand: false },
            { label: 'Agadeem, the Undercrypt', manaCost: '', isLand: true },
          ]}
          commanderTax={0}
          pool={pool()}
          serverPlan={autoTapServerPlan(autoTap)}
          autoTapEnabled
          onPreviewChange={onPreviewChange}
          onAutoTapStepsChange={onAutoTapStepsChange}
          onAutoTapAndCast={vi.fn()}
          onPayAndCast={vi.fn()}
          onCastFree={vi.fn()}
          onCancel={vi.fn()}
        />,
      );

      expect(onAutoTapStepsChange).toHaveBeenLastCalledWith(autoTap.steps);
      fireEvent.click(screen.getByRole('button', { name: /Agadeem, the Undercrypt/ }));

      expect(onPreviewChange).toHaveBeenLastCalledWith(expect.objectContaining({
        activeFace: undefined,
        isLandFace: true,
      }));
      expect(onAutoTapStepsChange).toHaveBeenLastCalledWith(null);
      expect(screen.queryByTestId('cast-mana-auto-tap')).not.toBeInTheDocument();
    });

    it('focuses Auto-tap & Cast when costless and does not focus it when tapping costs life', () => {
      const costless: GameCommands.PayCostAutoTapPlan = {
        feasible: true,
        steps: [
          { cardId: 101, cardName: 'Forest', abilityIndex: 0, choice: [], produced: 'G', lifeLoss: 0, restricted: false },
        ],
        spend: { w: 0, u: 0, b: 0, r: 0, g: 1, c: 0 },
        life: 0,
        tapLifeLoss: 0,
        excess: { w: 0, u: 0, b: 0, r: 0, g: 0, c: 0 },
        warnings: [],
        hasManualOnlySources: false,
      };
      const painful: GameCommands.PayCostAutoTapPlan = {
        ...costless,
        tapLifeLoss: 1,
        warnings: ['Deals 1 damage'],
      };
      const { rerender } = render(
        <CastManaDialog
          cardName="Llanowar Elves"
          faces={[{ label: 'Llanowar Elves', manaCost: '{G}', isLand: false }]}
          commanderTax={0}
          pool={pool()}
          serverPlan={autoTapServerPlan(costless)}
          autoTapEnabled
          onAutoTapAndCast={vi.fn()}
          onPayAndCast={vi.fn()}
          onCastFree={vi.fn()}
          onCancel={vi.fn()}
        />,
      );
      expect(screen.getByTestId('cast-mana-auto-tap')).toHaveFocus();

      rerender(
        <CastManaDialog
          cardName="Elvish Mystic"
          faces={[{ label: 'Elvish Mystic', manaCost: '{G}', isLand: false }]}
          commanderTax={0}
          pool={pool()}
          serverPlan={autoTapServerPlan(painful)}
          autoTapEnabled
          onAutoTapAndCast={vi.fn()}
          onPayAndCast={vi.fn()}
          onCastFree={vi.fn()}
          onCancel={vi.fn()}
        />,
      );
      expect(screen.getByTestId('cast-mana-auto-tap')).not.toHaveFocus();
    });

    it('does not steal focus from the X input when a costless auto-tap preview arrives', () => {
      const costless: GameCommands.PayCostAutoTapPlan = {
        feasible: true,
        steps: [
          { cardId: 101, cardName: 'Forest', abilityIndex: 0, choice: [], produced: 'G', lifeLoss: 0, restricted: false },
        ],
        spend: { w: 0, u: 0, b: 0, r: 0, g: 1, c: 0 },
        life: 0,
        tapLifeLoss: 0,
        excess: { w: 0, u: 0, b: 0, r: 0, g: 0, c: 0 },
        warnings: [],
        hasManualOnlySources: false,
      };
      const { rerender } = render(
        <CastManaDialog
          cardName="Green Sun"
          faces={[{ label: 'Green Sun', manaCost: '{X}{G}', isLand: false }]}
          commanderTax={0}
          pool={pool()}
          serverX={1}
          autoTapEnabled
          onAutoTapAndCast={vi.fn()}
          onPayAndCast={vi.fn()}
          onCastFree={vi.fn()}
          onCancel={vi.fn()}
        />,
      );
      const xInput = screen.getByLabelText('CastManaDialog.xLabel');
      xInput.focus();
      expect(xInput).toHaveFocus();

      rerender(
        <CastManaDialog
          cardName="Green Sun"
          faces={[{ label: 'Green Sun', manaCost: '{X}{G}', isLand: false }]}
          commanderTax={0}
          pool={pool()}
          serverPlan={autoTapServerPlan(costless, { cost: '1 G', baseCost: 'X G', xPaid: 1 })}
          serverX={1}
          autoTapEnabled
          onAutoTapAndCast={vi.fn()}
          onPayAndCast={vi.fn()}
          onCastFree={vi.fn()}
          onCancel={vi.fn()}
        />,
      );
      expect(screen.getByTestId('cast-mana-auto-tap')).toBeInTheDocument();
      expect(xInput).toHaveFocus();
    });
  });
});
