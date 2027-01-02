import { describe, expect, it } from 'vitest';
import {
  EMPTY_MANA_POOL,
  extractCastableCosts,
  type ManaPool,
} from './manaPayment';
import {
  planManaPayment,
  validateManualPayment,
} from './legacyManaPaymentFallback';
import type { SeatCardMeta } from './useSeatCardMetadata';

const pool = (overrides: Partial<ManaPool> = {}): ManaPool => ({ ...EMPTY_MANA_POOL, ...overrides });

describe('manaPayment — planManaPayment', () => {
  it('treats empty or {0} mana costs as free', () => {
    expect(planManaPayment('', pool()).status).toBe('free');
    expect(planManaPayment('{0}', pool()).status).toBe('free');
    expect(planManaPayment(undefined, pool()).status).toBe('free');
  });

  it('auto-pays exact colored mana costs when present, even with other colors in pool', () => {
    const plan = planManaPayment('{G}{G}', pool({ G: 3, U: 2, W: 1 }));
    expect(plan.status).toBe('auto');
    expect(plan.spend).toEqual(pool({ G: 2 }));
  });

  it('enforces strict colorless {C} pips', () => {
    const missing = planManaPayment('{1}{C}', pool({ G: 3 }));
    expect(missing.status).toBe('insufficient');
    expect(missing.missingColors.C).toBe(1);

    const exact = planManaPayment('{1}{C}', pool({ C: 1, G: 1 }));
    expect(exact.status).toBe('auto');
    expect(exact.spend).toEqual(pool({ C: 1, G: 1 }));
  });

  it('auto-pays generic costs when only one color remains or exact total remains', () => {
    // Only G left for {2} generic
    const single = planManaPayment('{2}{G}', pool({ G: 4 }));
    expect(single.status).toBe('auto');
    expect(single.spend).toEqual(pool({ G: 3 }));

    // Multiple colors left, but total remaining === generic required (no choice)
    const exactTotal = planManaPayment('{2}{G}', pool({ G: 1, W: 1, U: 1 }));
    expect(exactTotal.status).toBe('auto');
    expect(exactTotal.spend).toEqual(pool({ G: 1, W: 1, U: 1 }));
  });

  it('requires user choice when generic payment is ambiguous across multiple colors', () => {
    const plan = planManaPayment('{2}{G}', pool({ G: 2, W: 1, U: 1 }));
    expect(plan.status).toBe('needsChoice');
    // Suggested spend covers {G} + 2 generic = 3 total
    expect(plan.spend.G).toBeGreaterThanOrEqual(1);
    expect(plan.spend.W + plan.spend.U + plan.spend.G).toBe(3);
  });

  it('prefers colorless first in suggested generic spend', () => {
    const plan = planManaPayment('{1}{W}', pool({ W: 2, C: 1, U: 1 }));
    expect(plan.status).toBe('needsChoice');
    expect(plan.spend).toEqual(pool({ W: 1, C: 1 }));
  });

  it('handles hybrid pips unambiguously when only one color is available, and prompts when both are', () => {
    const unique = planManaPayment('{W/U}', pool({ U: 2, R: 1 }));
    expect(unique.status).toBe('auto');
    expect(unique.spend).toEqual(pool({ U: 1 }));

    const ambiguous = planManaPayment('{W/U}', pool({ W: 1, U: 1 }));
    expect(ambiguous.status).toBe('needsChoice');

    const missing = planManaPayment('{W/U}', pool({ R: 2, G: 2 }));
    expect(missing.status).toBe('insufficient');
  });

  it('handles twobrid {2/W} costs', () => {
    const onlyGeneric = planManaPayment('{2/W}', pool({ G: 2 }));
    expect(onlyGeneric.status).toBe('auto');
    expect(onlyGeneric.spend).toEqual(pool({ G: 2 }));

    const bothOptions = planManaPayment('{2/W}', pool({ W: 1, G: 2 }));
    expect(bothOptions.status).toBe('needsChoice');
  });

  it('never silently auto-deducts life for Phyrexian mana', () => {
    const withLifeOnly = planManaPayment('{W/P}', pool(), { life: 20 });
    expect(withLifeOnly.status).toBe('needsChoice');
    expect(withLifeOnly.life).toBe(2);

    const withManaAndLife = planManaPayment('{W/P}', pool({ W: 1 }), { life: 20 });
    expect(withManaAndLife.status).toBe('needsChoice');
    expect(withManaAndLife.spend).toEqual(pool({ W: 1 }));
    expect(withManaAndLife.life).toBe(0);
  });

  it('prompts for {X} spells when extra mana is available, and auto-pays when pool matches fixed cost exactly', () => {
    const exactFixed = planManaPayment('{X}{G}{G}', pool({ G: 2 }));
    expect(exactFixed.status).toBe('auto');
    expect(exactFixed.spend).toEqual(pool({ G: 2 }));

    const extraAvailable = planManaPayment('{X}{G}{G}', pool({ G: 4 }));
    expect(extraAvailable.status).toBe('needsChoice');
    expect(extraAvailable.xCount).toBe(1);
  });

  it('includes commander tax in the generic requirement', () => {
    const insufficient = planManaPayment('{1}{G}', pool({ G: 2 }), { commanderTax: 2 });
    expect(insufficient.status).toBe('insufficient');
    expect(insufficient.shortfall).toBe(2);

    const exact = planManaPayment('{1}{G}', pool({ G: 4 }), { commanderTax: 2 });
    expect(exact.status).toBe('auto');
    expect(exact.spend).toEqual(pool({ G: 4 }));
  });

  it('blocks insufficient mana and reports missing colors / shortfall', () => {
    const missingColor = planManaPayment('{2}{W}{W}', pool({ W: 1, G: 4 }));
    expect(missingColor.status).toBe('insufficient');
    expect(missingColor.missingColors).toEqual(pool({ W: 1 }));

    const missingGeneric = planManaPayment('{3}{U}', pool({ U: 2 }));
    expect(missingGeneric.status).toBe('insufficient');
    expect(missingGeneric.shortfall).toBe(2);
  });

  it('plans payments identically for unbraced Cockatrice XML mana costs', () => {
    const insufficient = planManaPayment('3RG', pool({ G: 2 }));
    expect(insufficient.status).toBe('insufficient');
    expect(insufficient.missingColors).toEqual(pool({ R: 1 }));
    expect(insufficient.spend).toEqual(pool({ G: 2 }));

    const exact = planManaPayment('3RG', pool({ R: 1, G: 4 }));
    expect(exact.status).toBe('auto');
    expect(exact.spend).toEqual(pool({ R: 1, G: 4 }));

    const single = planManaPayment('U', pool());
    expect(single.status).toBe('insufficient');
    expect(single.missingColors).toEqual(pool({ U: 1 }));
  });
});

describe('manaPayment — validateManualPayment', () => {
  it('validates exact, partial, and overpaid selections', () => {
    const p = pool({ G: 2, W: 2 });
    expect(validateManualPayment('{2}{G}', p, pool({ G: 1, W: 2 }))).toEqual({
      complete: true,
      overpaid: 0,
      xValue: null,
      shortfall: 0,
    });
    expect(validateManualPayment('{2}{G}', p, pool({ G: 1, W: 1 })).complete).toBe(false);
    expect(validateManualPayment('{2}{G}', p, pool({ G: 2, W: 2 }))).toEqual({
      complete: false,
      overpaid: 1,
      xValue: null,
      shortfall: 0,
    });
  });

  it('computes X for {X} and {X}{X} costs', () => {
    const p = pool({ G: 5 });
    expect(validateManualPayment('{X}{G}', p, pool({ G: 4 }))).toEqual({
      complete: true,
      overpaid: 0,
      xValue: 3,
      shortfall: 0,
    });
    expect(validateManualPayment('{X}{X}{G}', p, pool({ G: 5 }))).toEqual({
      complete: true,
      overpaid: 0,
      xValue: 2,
      shortfall: 0,
    });
    expect(validateManualPayment('{X}{X}{G}', p, pool({ G: 4 }))).toEqual({
      complete: false,
      overpaid: 1,
      xValue: 1,
      shortfall: 0,
    });
  });
});

describe('manaPayment — extractCastableCosts', () => {
  it('returns land flag for lands and front face for transform DFCs', () => {
    const forest: SeatCardMeta = { typeLine: 'Basic Land — Forest', manaCost: '' };
    expect(extractCastableCosts('Forest', forest)).toEqual([{ label: 'Forest', manaCost: '', isLand: true }]);

    const transformDfc: SeatCardMeta = {
      typeLine: 'Legendary Creature // Enchantment Creature',
      manaCost: '{1}{R}{G}',
      faces: [
        { name: 'Terra, Magical Adept', typeLine: 'Legendary Creature', manaCost: '{1}{R}{G}' },
        { name: 'Esper Terra', typeLine: 'Legendary Enchantment Creature', manaCost: '' },
      ],
    };
    expect(extractCastableCosts('Terra, Magical Adept', transformDfc)).toEqual([
      { label: 'Terra, Magical Adept', manaCost: '{1}{R}{G}', isLand: false },
    ]);
  });

  it('offers only the front face of a transform DFC whose back is a land, but both faces of a modal DFC', () => {
    const faces = [
      { name: 'Legion\'s Landing', typeLine: 'Legendary Enchantment', manaCost: '{W}' },
      { name: 'Adanto, the First Fort', typeLine: 'Legendary Land', manaCost: '' },
    ];
    expect(extractCastableCosts('Legion\'s Landing', { layout: 'transform', typeLine: 'x', manaCost: '{W}', faces })).toEqual([
      { label: 'Legion\'s Landing', manaCost: '{W}', isLand: false },
    ]);
    expect(extractCastableCosts('Legion\'s Landing', { layout: 'modal_dfc', typeLine: 'x', manaCost: '{W}', faces })).toEqual([
      { label: 'Legion\'s Landing', manaCost: '{W}', isLand: false },
      { label: 'Adanto, the First Fort', manaCost: '', isLand: true },
    ]);
  });

  it('does not offer a transform back face even when the card is named exactly as the back face', () => {
    const faces = [
      { name: 'Legion\'s Landing', typeLine: 'Legendary Enchantment', manaCost: '{W}' },
      { name: 'Adanto, the First Fort', typeLine: 'Legendary Land', manaCost: '' },
    ];
    expect(extractCastableCosts('Adanto, the First Fort', { layout: 'transform', typeLine: 'x', manaCost: '{W}', faces })).toEqual([
      { label: 'Legion\'s Landing', manaCost: '{W}', isLand: false },
    ]);
  });

  it('returns both faces for MDFCs and split/adventure cards', () => {
    const mdfc: SeatCardMeta = {
      typeLine: 'Sorcery // Land',
      manaCost: '{2}{G}',
      faces: [
        { name: 'Bala Ged Recovery', typeLine: 'Sorcery', manaCost: '{2}{G}' },
        { name: 'Bala Ged Sanctuary', typeLine: 'Land', manaCost: '' },
      ],
    };
    expect(extractCastableCosts('Bala Ged Recovery', mdfc)).toEqual([
      { label: 'Bala Ged Recovery', manaCost: '{2}{G}', isLand: false },
      { label: 'Bala Ged Sanctuary', manaCost: '', isLand: true },
    ]);

    const split: SeatCardMeta = { typeLine: 'Instant // Instant', manaCost: '{1}{R} // {1}{U}' };
    expect(extractCastableCosts('Fire // Ice', split)).toEqual([
      { label: 'Fire', manaCost: '{1}{R}', isLand: false },
      { label: 'Ice', manaCost: '{1}{U}', isLand: false },
    ]);
  });
});
