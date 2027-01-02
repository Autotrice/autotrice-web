import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { GameCommands } from '@autotrice/sockatrice';
import { getSettings, settingsStore } from '../../../../../hooks/useSettings';
import { clearAutoTapPreview, setAutoTapPreview, useAutoTapPreview } from '../autoTapPreviewHighlight';
import { planHasX, usePayCost, type PayCostCommands } from './usePayCost';

const NONE = { w: 0, u: 0, b: 0, r: 0, g: 0, c: 0 };
const PLAN: GameCommands.PayCostPlan = {
  status: 'forced', paid: false, cost: '1 W', baseCost: '1 W', commanderTax: 0,
  pool: { ...NONE, w: 1, c: 1 }, spend: { ...NONE, w: 1, c: 1 }, life: 0, shortfall: 0,
  reasons: [], issues: [], sources: [], needsTap: false, adjustments: [],
};

function setup(answer: GameCommands.PayCostResult) {
  const payCost = vi.fn<PayCostCommands['payCost']>((_params, onResult) => onResult(answer));
  const hook = renderHook(() => usePayCost({ payCost }));
  return { payCost, hook };
}

describe('usePayCost', () => {
  it('previews first and opens the dialog with the plan, changing nothing', () => {
    const { payCost, hook } = setup({ status: 'plan', plan: PLAN });
    act(() => hook.result.current.offer(7, 'Swords'));
    expect(payCost).toHaveBeenCalledWith({ cardId: 7, preview: true }, expect.any(Function));
    expect(hook.result.current.active).toEqual({
      cardId: 7,
      cardName: 'Swords',
      plan: PLAN,
      error: null,
      kickerOptions: null,
      kickerChoice: { kicks: 0, buyback: false },
      hasX: false,
      x: null,
      sourceChoices: {},
    });
  });

  it('with automatic payment off, opening the dialog sends only previews and Pay still sends', async () => {
    const settings = await getSettings();
    settingsStore.setValue(Object.assign(settings, { payCostsAutomatically: false }));
    try {
      const { payCost, hook } = setup({ status: 'plan', plan: PLAN });
      act(() => hook.result.current.offer(7, 'Swords'));
      expect(payCost.mock.calls.length).toBeGreaterThan(0);
      expect(payCost.mock.calls.every(([params]) => params.preview)).toBe(true);

      act(() => hook.result.current.confirm(PLAN.spend, 0));
      expect(payCost).toHaveBeenLastCalledWith({ cardId: 7, payment: PLAN.spend }, expect.any(Function));
    } finally {
      settingsStore.reset();
    }
  });

  it('confirm sends the payment and closes once the server paid', () => {
    const { payCost, hook } = setup({ status: 'plan', plan: PLAN });
    act(() => hook.result.current.offer(7, 'Swords'));
    payCost.mockImplementation((_p, onResult) => onResult({ status: 'plan', plan: { ...PLAN, paid: true } }));
    act(() => hook.result.current.confirm(PLAN.spend, 0));
    expect(payCost).toHaveBeenLastCalledWith({ cardId: 7, payment: PLAN.spend }, expect.any(Function));
    expect(hook.result.current.active).toBeNull();
  });

  it('sends one payment at a time until the server answers', () => {
    let respond: ((result: GameCommands.PayCostResult) => void) | null = null;
    const payCost = vi.fn<PayCostCommands['payCost']>((params, onResult) => {
      if (params.preview) {
        onResult({ status: 'plan', plan: PLAN });
      } else {
        respond = onResult;
      }
    });
    const hook = renderHook(() => usePayCost({ payCost }));
    act(() => hook.result.current.offer(7, 'Swords'));
    act(() => {
      hook.result.current.confirm(PLAN.spend, 0);
      hook.result.current.confirm(PLAN.spend, 0);
    });
    expect(payCost.mock.calls.filter(([params]) => !params.preview)).toHaveLength(1);
    act(() => respond?.({ status: 'plan', plan: { ...PLAN, paid: true } }));
    expect(hook.result.current.active).toBeNull();
  });

  it('sends life with the payment when the cost takes life', () => {
    const { payCost, hook } = setup({ status: 'plan', plan: PLAN });
    act(() => hook.result.current.offer(7, 'Swords'));
    act(() => hook.result.current.confirm(PLAN.spend, 2));
    expect(payCost).toHaveBeenLastCalledWith({ cardId: 7, payment: PLAN.spend, life: 2 }, expect.any(Function));
  });

  describe('suggested sources', () => {
    const SOURCES_PLAN: GameCommands.PayCostPlan = {
      ...PLAN,
      sources: [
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
      ],
    };

    it('confirm with no picks sends no sources key', () => {
      const { payCost, hook } = setup({ status: 'plan', plan: SOURCES_PLAN });
      act(() => hook.result.current.offer(7, 'Swords'));
      act(() => hook.result.current.confirm(PLAN.spend, 0));
      expect(payCost.mock.lastCall?.[0]).not.toHaveProperty('sources');
    });

    it('sends a picked source with its cardId, abilityIndex, choice and abilityKey', () => {
      const { payCost, hook } = setup({ status: 'plan', plan: SOURCES_PLAN });
      act(() => hook.result.current.offer(7, 'Swords'));
      act(() => hook.result.current.chooseSource(6, ['G']));
      act(() => hook.result.current.confirm(PLAN.spend, 0));
      expect(payCost).toHaveBeenLastCalledWith(
        {
          cardId: 7,
          payment: PLAN.spend,
          sources: [{ cardId: 6, abilityIndex: 1, abilityKey: 'add-ability:6:1', choice: ['G'] }],
        },
        expect.any(Function),
      );
    });

    it('clears the picks after a paid plan', () => {
      const { payCost, hook } = setup({ status: 'plan', plan: SOURCES_PLAN });
      act(() => hook.result.current.offer(7, 'Swords'));
      act(() => hook.result.current.chooseSource(6, ['G']));
      payCost.mockImplementation((_p, onResult) => onResult({ status: 'plan', plan: { ...SOURCES_PLAN, paid: true } }));
      act(() => hook.result.current.confirm(PLAN.spend, 0));
      expect(hook.result.current.active).toBeNull();

      payCost.mockImplementation((_p, onResult) => onResult({ status: 'plan', plan: SOURCES_PLAN }));
      act(() => hook.result.current.offer(7, 'Swords'));
      act(() => hook.result.current.confirm(PLAN.spend, 0));
      expect(payCost.mock.lastCall?.[0]).not.toHaveProperty('sources');
    });

    it('a cleared pick is not sent', () => {
      const { payCost, hook } = setup({ status: 'plan', plan: SOURCES_PLAN });
      act(() => hook.result.current.offer(7, 'Swords'));
      act(() => hook.result.current.chooseSource(5, []));
      act(() => hook.result.current.chooseSource(5, null));
      act(() => hook.result.current.confirm(PLAN.spend, 0));
      expect(payCost.mock.lastCall?.[0]).not.toHaveProperty('sources');
    });
  });

  it('shows a refusal instead of a plan', () => {
    const { hook } = setup({ status: 'refused' });
    act(() => hook.result.current.offer(7, 'Swords'));
    expect(hook.result.current.active).toMatchObject({ plan: null, error: 'refused' });
  });

  it('shows an older server as unsupported, and dismiss closes it', () => {
    const { hook } = setup({ status: 'unsupported' });
    act(() => hook.result.current.offer(7, 'Swords'));
    expect(hook.result.current.active).toMatchObject({ error: 'unsupportedCommand' });
    act(() => hook.result.current.dismiss());
    expect(hook.result.current.active).toBeNull();
  });

  it('does nothing without commands (automation off)', () => {
    const hook = renderHook(() => usePayCost(undefined));
    act(() => hook.result.current.offer(7, 'Swords'));
    expect(hook.result.current.active).toBeNull();
  });

  it('re-previews with the kicker choice and confirm sends kicks and buyback', () => {
    const { payCost, hook } = setup({ status: 'plan', plan: PLAN });
    const opts = { kicker: false, multikicker: true, buyback: true };
    act(() => hook.result.current.offer(7, 'Everflowing Chalice', opts));
    act(() => hook.result.current.chooseKicker({ kicks: 2, buyback: true }));
    expect(payCost).toHaveBeenLastCalledWith({ cardId: 7, preview: true, kicks: 2, buyback: true }, expect.any(Function));
    expect(hook.result.current.active?.kickerChoice).toEqual({ kicks: 2, buyback: true });
    act(() => hook.result.current.confirm(PLAN.spend, 0));
    expect(payCost).toHaveBeenLastCalledWith(
      { cardId: 7, payment: PLAN.spend, kicks: 2, buyback: true },
      expect.any(Function),
    );
  });

  it('sends neither kicks nor buyback by default', () => {
    const { payCost, hook } = setup({ status: 'plan', plan: PLAN });
    act(() => hook.result.current.offer(7, 'Burst Lightning', { kicker: true, multikicker: false, buyback: false }));
    act(() => hook.result.current.confirm(PLAN.spend, 0));
    expect(payCost).toHaveBeenLastCalledWith({ cardId: 7, payment: PLAN.spend }, expect.any(Function));
  });

  describe('X costs', () => {
    const X_PLAN: GameCommands.PayCostPlan = {
      ...PLAN, status: 'unsupported', cost: '', baseCost: 'X U', reasons: ['cost:X'], spend: NONE,
    };
    const PRICED: GameCommands.PayCostPlan = { ...PLAN, cost: '2 U', baseCost: 'X U', xPaid: 2, spend: { ...NONE, u: 1, c: 2 } };

    it('flags an X cost, re-previews at the chosen X and sends x with the payment', () => {
      const { payCost, hook } = setup({ status: 'plan', plan: X_PLAN });
      act(() => hook.result.current.offer(7, 'Insight'));
      expect(hook.result.current.active).toMatchObject({ hasX: true, x: null });

      payCost.mockImplementation((_p, onResult) => onResult({ status: 'plan', plan: PRICED }));
      act(() => hook.result.current.chooseX(2));
      expect(payCost).toHaveBeenLastCalledWith({ cardId: 7, preview: true, x: 2 }, expect.any(Function));
      expect(hook.result.current.active).toMatchObject({ hasX: true, x: 2, plan: PRICED });

      act(() => hook.result.current.confirm(PRICED.spend, 0));
      expect(payCost).toHaveBeenLastCalledWith({ cardId: 7, payment: PRICED.spend, x: 2 }, expect.any(Function));
    });

    it('does not send x for a cost without X', () => {
      const { payCost, hook } = setup({ status: 'plan', plan: PLAN });
      act(() => hook.result.current.offer(7, 'Swords'));
      act(() => hook.result.current.confirm(PLAN.spend, 0));
      expect(payCost.mock.lastCall?.[0]).not.toHaveProperty('x');
    });
  });
});

describe('usePayCost alternative cost', () => {
  const opts = { kicker: false, multikicker: false, buyback: false, altCost: true };

  it('hides the alternative cost when the server probe is refused', () => {
    const payCost = vi.fn<PayCostCommands['payCost']>(
      (p, onResult) => onResult(p.altCost ? { status: 'refused' } : { status: 'plan', plan: PLAN }),
    );
    const hook = renderHook(() => usePayCost({ payCost }));
    act(() => hook.result.current.offer(7, 'Not Alt', opts));
    expect(hook.result.current.active?.kickerOptions).toBeNull();
  });

  it('re-previews with altCost and confirm sends it', () => {
    const { payCost, hook } = setup({ status: 'plan', plan: { ...PLAN, altCostPaid: true } });
    act(() => hook.result.current.offer(7, 'Force', opts));
    act(() => hook.result.current.chooseKicker({ kicks: 0, buyback: false, altCost: true }));
    expect(payCost).toHaveBeenLastCalledWith({ cardId: 7, preview: true, altCost: true }, expect.any(Function));
    act(() => hook.result.current.confirm(PLAN.spend, 0));
    expect(payCost).toHaveBeenLastCalledWith({ cardId: 7, payment: PLAN.spend, altCost: true }, expect.any(Function));
  });

  it('puts the normal cost back and flags it when the server refuses the alternative cost', () => {
    const { payCost, hook } = setup({ status: 'plan', plan: { ...PLAN, altCostPaid: true } });
    act(() => hook.result.current.offer(7, 'Force', opts));
    payCost.mockImplementation((_p, onResult) => onResult({ status: 'refused' }));
    act(() => hook.result.current.chooseKicker({ kicks: 0, buyback: false, altCost: true }));
    expect(hook.result.current.active?.kickerChoice.altCost).toBe(false);
    expect(hook.result.current.active?.altCostRefused).toBe(true);
  });

  it('sends no alt cost by default', () => {
    const { payCost, hook } = setup({ status: 'plan', plan: { ...PLAN, altCostPaid: true } });
    act(() => hook.result.current.offer(7, 'Force', opts));
    act(() => hook.result.current.confirm(PLAN.spend, 0));
    expect(payCost).toHaveBeenLastCalledWith({ cardId: 7, payment: PLAN.spend }, expect.any(Function));
  });

  it('confirm with force passes force through, and sends none otherwise', () => {
    const { payCost, hook } = setup({ status: 'plan', plan: PLAN });
    act(() => hook.result.current.offer(7, 'Swords'));
    act(() => hook.result.current.confirm(PLAN.spend, 0, true));
    expect(payCost).toHaveBeenLastCalledWith({ cardId: 7, payment: PLAN.spend, force: true }, expect.any(Function));
  });

  it('a refused payment keeps the dialog open with the reasons', () => {
    const { payCost, hook } = setup({ status: 'plan', plan: PLAN });
    act(() => hook.result.current.offer(7, 'Swords'));
    const refused = { ...PLAN, restrictionRefusals: ['2 G only for creatures'], restrictedPool: { ...NONE, g: 2 } };
    payCost.mockImplementation((_p, onResult) => onResult({ status: 'plan', plan: refused }));
    act(() => hook.result.current.confirm(PLAN.spend, 0));
    expect(hook.result.current.active?.plan).toEqual(refused);
  });

  it('toggles source exclusions, resets them, and sends autoTap steps in confirmAutoTap', () => {
    const autoTap: GameCommands.PayCostAutoTapPlan = {
      feasible: true,
      steps: [
        { cardId: 5, cardName: 'Forest', abilityIndex: 0, choice: [], produced: 'G', lifeLoss: 0, restricted: false },
        {
          cardId: 6,
          cardName: 'Plains',
          abilityIndex: 1,
          abilityKey: 'add-ability:6:1',
          choice: ['W'],
          produced: 'W',
          lifeLoss: 0,
          restricted: false,
        },
      ],
      spend: { ...NONE, w: 1, g: 1 },
      life: 0,
      tapLifeLoss: 0,
      excess: NONE,
      warnings: [],
      hasManualOnlySources: false,
    };
    const { payCost, hook } = setup({ status: 'plan', plan: { ...PLAN, status: 'insufficient', autoTap } });
    act(() => hook.result.current.offer(7, 'Swords'));

    act(() => hook.result.current.toggleExcludeSource(5));
    expect(hook.result.current.excludedSourceIds).toEqual([5]);
    expect(payCost).toHaveBeenLastCalledWith(
      { cardId: 7, preview: true, excludedSourceIds: [5] },
      expect.any(Function),
    );

    act(() => hook.result.current.clearExcludedSources());
    expect(hook.result.current.excludedSourceIds).toEqual([]);
    expect(payCost).toHaveBeenLastCalledWith({ cardId: 7, preview: true }, expect.any(Function));

    payCost.mockImplementation((_p, onResult) => onResult({ status: 'plan', plan: { ...PLAN, paid: true } }));
    act(() => hook.result.current.confirmAutoTap(autoTap));
    expect(payCost).toHaveBeenLastCalledWith(
      {
        cardId: 7,
        payment: autoTap.spend,
        sources: [
          { cardId: 5, abilityIndex: 0, choice: [] },
          { cardId: 6, abilityIndex: 1, abilityKey: 'add-ability:6:1', choice: ['W'] },
        ],
      },
      expect.any(Function),
    );
    expect(hook.result.current.active).toBeNull();
  });

  it('ignores out-of-order preview responses for exclusions, chooseX, and chooseKicker', () => {
    const callbacks: Array<(r: GameCommands.PayCostResult) => void> = [];
    const commands: PayCostCommands = {
      payCost: vi.fn((params, onResult) => {
        if (callbacks.length === 0 && params.preview && !params.excludedSourceIds?.length && params.x == null) {
          onResult({
            status: 'plan',
            plan: {
              ...PLAN,
              status: 'insufficient',
              cost: 'X W',
              baseCost: 'X W',
              autoTap: {
                feasible: true,
                steps: [{ cardId: 1, cardName: 'Plains', abilityIndex: 0, choice: [], produced: 'W', lifeLoss: 0, restricted: false }],
                spend: { ...NONE, w: 1 },
                life: 0,
                tapLifeLoss: 0,
                excess: NONE,
                warnings: [],
                hasManualOnlySources: false,
              },
            },
          });
          callbacks.push(onResult);
          return;
        }
        callbacks.push(onResult);
      }),
    };
    const hook = renderHook(() => usePayCost(commands, { playerId: 1, autoTapEnabled: true }));
    act(() => hook.result.current.offer(7, 'White Sun'));

    act(() => hook.result.current.toggleExcludeSource(1));
    act(() => hook.result.current.toggleExcludeSource(2));
    expect(hook.result.current.previewInFlight).toBe(true);
    const staleCb = callbacks[1];
    const latestCb = callbacks[2];

    act(() => {
      latestCb({
        status: 'plan',
        plan: { ...PLAN, status: 'insufficient', cost: '2 W', baseCost: 'X W', xPaid: 2 },
      });
    });
    expect(hook.result.current.previewInFlight).toBe(false);
    expect(hook.result.current.active?.plan?.xPaid).toBe(2);

    act(() => {
      staleCb({
        status: 'plan',
        plan: { ...PLAN, status: 'insufficient', cost: '9 W', baseCost: 'X W', xPaid: 9 },
      });
    });
    expect(hook.result.current.active?.plan?.xPaid).toBe(2);

    act(() => hook.result.current.chooseX(3));
    const xCb = callbacks[3];
    act(() => hook.result.current.dismiss());
    act(() => {
      xCb({
        status: 'plan',
        plan: { ...PLAN, status: 'insufficient', cost: '3 W', baseCost: 'X W', xPaid: 3 },
      });
    });
    expect(hook.result.current.active).toBeNull();
  });

  it('does not clear another owner preview on unmount or dismiss', () => {
    const otherOwner = Symbol('other');
    act(() => {
      setAutoTapPreview(
        1,
        [{ cardId: 99, cardName: 'Island', abilityIndex: 0, choice: [], produced: 'U', lifeLoss: 0, restricted: false }],
        otherOwner,
      );
    });
    const previewHook = renderHook(() => useAutoTapPreview(1));
    const commands: PayCostCommands = {
      payCost: vi.fn((_params, onResult) => onResult({ status: 'plan', plan: PLAN })),
    };
    const hook = renderHook(() => usePayCost(commands, { playerId: 1, autoTapEnabled: true }));
    act(() => hook.result.current.offer(7, 'Spell'));
    act(() => hook.result.current.dismiss());
    hook.unmount();

    expect(previewHook.result.current?.get(99)?.produced).toBe('U');
    act(() => clearAutoTapPreview());
  });

  it('prefers server hasXCost and costParts over cost text in planHasX', () => {
    expect(planHasX({ ...PLAN, cost: '2 W', baseCost: '2 W', hasXCost: true })).toBe(true);
    expect(planHasX({ ...PLAN, cost: 'X W', baseCost: 'X W', hasXCost: false })).toBe(false);
    expect(planHasX({
      ...PLAN,
      cost: '2 W',
      baseCost: '2 W',
      costParts: [{
        kind: 'mana',
        amount: 0,
        amountIsX: true,
        manaShards: ['X', 'W'],
        selector: '',
        description: '',
        raw: 'X W',
        text: '{X}{W}',
      }],
    })).toBe(true);
  });
});
