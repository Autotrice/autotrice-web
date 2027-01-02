import { describe, expect, it, vi } from 'vitest';
import {
  altCostManaFromAdvertised,
  fetchAdvertisedAltCosts,
  hasActiveKickerChoice,
  initialKickerChoice,
  kickerManaCostsFromText,
  kickerOptionsFromText,
  kickerParams,
  offersKickerChoice,
  parsePureManaCost,
  withAdvertisedAltCost,
} from './kickerOptions';

describe('kickerOptionsFromText', () => {
  it('reads kicker, multikicker and buyback lines', () => {
    expect(kickerOptionsFromText('Kicker {R} (You may pay an additional {R}.)\nDeal 2 damage.')).toEqual({
      kicker: true, multikicker: false, buyback: false,
    });
    expect(kickerOptionsFromText('Multikicker {2}{G}\nCreate a token.')?.multikicker).toBe(true);
    expect(kickerOptionsFromText('Buyback {3}\nDraw a card.')?.buyback).toBe(true);
  });

  it('ignores cards that only mention kicked in text or have no text', () => {
    expect(kickerOptionsFromText('If this spell was kicked, draw a card.')).toBeNull();
    expect(kickerOptionsFromText('Flying')).toBeNull();
    expect(kickerOptionsFromText(undefined)).toBeNull();
  });
});

describe('extra costs counted in kicks', () => {
  it('offers offspring once and squad, replicate and Taste of Paradise by count', () => {
    expect(kickerOptionsFromText('Offspring {1} (You may pay an additional {1}.)\nHaste')).toMatchObject({
      kicker: true, multikicker: false, extraCost: 'offspring', sendsZeroKicks: true,
    });
    expect(kickerOptionsFromText('Squad {2} (Reminder.)\nFlying')).toMatchObject({ multikicker: true, extraCost: 'squad' });
    expect(kickerOptionsFromText('Replicate {R}\nDeal 1 damage.')).toMatchObject({ multikicker: true, extraCost: 'replicate' });
    const taste = 'As an additional cost to cast this spell, you may pay {1}{G} any number of times.\nYou gain 3 life.';
    expect(kickerOptionsFromText(taste)).toMatchObject({ multikicker: true, extraCost: 'extra' });
    expect(kickerManaCostsFromText(taste)).toEqual({ multikicker: '{1}{G}' });
    expect(kickerManaCostsFromText('Offspring {1}')).toEqual({ kicker: '{1}' });
  });

  it('offers nothing for a squad cost that is not mana, but still says it was not paid', () => {
    const options = kickerOptionsFromText('Squad\u2014Exile four cards from your graveyard. (Reminder.)\nMenace');
    expect(options).toMatchObject({ kicker: false, multikicker: false, buyback: false });
    expect(offersKickerChoice(options)).toBe(false);
    expect(kickerParams(initialKickerChoice(options))).toEqual({ kicks: 0 });
  });

  it('leaves kicks out for plain kicker', () => {
    expect(kickerParams(initialKickerChoice(kickerOptionsFromText('Kicker {R}')))).toEqual({});
  });
});

describe('kickerParams', () => {
  it('sends nothing for the default choice', () => {
    expect(kickerParams(undefined)).toEqual({});
    expect(kickerParams({ kicks: 0, buyback: false })).toEqual({});
    expect(kickerParams({ kicks: 3, buyback: true })).toEqual({ kicks: 3, buyback: true });
  });
});

describe('alternative cost', () => {
  it('no longer guesses from rules text', () => {
    expect(kickerOptionsFromText('You may pay {1}{U} rather than pay this spell\'s mana cost.\nCounter target spell.')).toBeNull();
    expect(kickerOptionsFromText('If you control a commander, you may cast this spell without paying its mana cost.')).toBeNull();
  });

  it('offers the alternative cost the server advertises and can charge', () => {
    const alt = { index: 0, text: 'Pay 1 life and exile a blue card.', cost: 'PayLife<1>', automated: true, reason: '' };
    expect(withAdvertisedAltCost(null, [alt])).toEqual({
      kicker: false, multikicker: false, buyback: false, altCost: true, altCostLabel: 'Pay 1 life and exile a blue card.',
    });
    const kicker = { kicker: true, multikicker: false, buyback: false };
    expect(withAdvertisedAltCost(kicker, [{ ...alt, text: '' }])).toEqual({ ...kicker, altCost: true });
    expect(withAdvertisedAltCost(kicker, [{ ...alt, automated: false, reason: 'unreadable' }])).toBe(kicker);
    expect(withAdvertisedAltCost(null, [])).toBeNull();
    expect(withAdvertisedAltCost(null, undefined)).toBeNull();
  });

  it('asks the server, and the face for a multi-face card', async () => {
    const alt = { index: 0, text: 'Free', cost: '0', automated: true, reason: '' };
    const base = { status: 'automated' as const, reasons: [], summary: '', abilities: [] };
    const query = vi.fn()
      .mockResolvedValueOnce({ ...base, faceNames: ['A', 'B'], altCosts: [] })
      .mockResolvedValueOnce({ ...base, faceNames: ['A'], altCosts: [alt] });
    await expect(fetchAdvertisedAltCosts(query, 3, 'A')).resolves.toEqual([alt]);
    expect(query).toHaveBeenLastCalledWith(3, { cardName: 'A', faceName: 'A' });
    await expect(fetchAdvertisedAltCosts(null, 3, 'A')).resolves.toEqual([]);
    await expect(fetchAdvertisedAltCosts(vi.fn().mockRejectedValue(new Error('x')), 3, 'A')).resolves.toEqual([]);
  });

  it('sends alt_cost only when chosen', () => {
    expect(kickerParams({ kicks: 0, buyback: false, altCost: false })).toEqual({});
    expect(kickerParams({ kicks: 0, buyback: false, altCost: true })).toEqual({ altCost: true });
  });

  it('extracts pure mana costs for kicker/multikicker/buyback and advertised alternative costs', () => {
    expect(parsePureManaCost('6 U')).toBe('6 U');
    expect(parsePureManaCost('0')).toBe('0');
    expect(parsePureManaCost('PayLife<1> ExileFromHand<1/Card.Blue>')).toBeNull();
    expect(parsePureManaCost('')).toBeNull();

    expect(kickerManaCostsFromText('Kicker {3}{U} (You may pay an additional {3}{U}.)\nMill half.')).toEqual({
      kicker: '{3}{U}',
    });
    expect(kickerManaCostsFromText('Multikicker {2}{G}\nBuyback {3}\nDo thing.')).toEqual({
      multikicker: '{2}{G}',
      buyback: '{3}',
    });
    expect(kickerManaCostsFromText('Kicker—Sacrifice a creature.\nDestroy target.')).toEqual({});
    expect(kickerManaCostsFromText('Kicker {1}{R} and sacrifice a land\nDamage.')).toEqual({});

    expect(altCostManaFromAdvertised([{ index: 0, text: 'Overload 6 U', cost: '6 U', automated: true, reason: '' }])).toBe('6 U');
    expect(altCostManaFromAdvertised([{ index: 0, text: 'Free', cost: '0', automated: true, reason: '' }])).toBe('0');
    expect(altCostManaFromAdvertised([{ index: 0, text: 'Force', cost: 'PayLife<1>', automated: true, reason: '' }])).toBeUndefined();
    expect(altCostManaFromAdvertised([{
      index: 0,
      text: 'Hybrid/Phyrexian',
      cost: '',
      automated: true,
      reason: '',
      costParts: [{
        kind: 'mana',
        amount: 0,
        amountIsX: false,
        manaShards: ['2W', 'WU', 'BP'],
        selector: '',
        description: '',
        raw: '',
        text: '{2/W}{W/U}{B/P}',
      }],
    }])).toBe('{2/W} {W/U} {B/P}');
    expect(altCostManaFromAdvertised([{
      index: 0,
      text: 'Empty shards',
      cost: '',
      automated: true,
      reason: '',
      costParts: [{
        kind: 'mana',
        amount: 0,
        amountIsX: false,
        manaShards: [],
        selector: '',
        description: '',
        raw: '',
        text: '',
      }],
    }])).toBeUndefined();

    expect(hasActiveKickerChoice(undefined)).toBe(false);
    expect(hasActiveKickerChoice({ kicks: 0, buyback: false })).toBe(false);
    expect(hasActiveKickerChoice({ kicks: 0, buyback: false, altCost: true })).toBe(true);
    expect(hasActiveKickerChoice({ kicks: 1, buyback: false })).toBe(true);
    expect(hasActiveKickerChoice({ kicks: 0, buyback: true })).toBe(true);
  });
});
