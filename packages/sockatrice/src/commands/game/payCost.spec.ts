vi.mock('../../WebClient');

import type { Mock } from 'vitest';
import { create, isFieldSet } from '@bufbuild/protobuf';
import { WebClient } from '../../WebClient';
import {
  Command_PayCostSchema,
  Command_PayCost_ext,
  Response_PayCostSchema,
  Response_PayCost_Status,
  Response_PayCost_ext,
  Response_ResponseCode,
  ResponseSchema,
  ServerInfo_CostPart_Kind,
} from '../../generated';
import { makeCallbackHelpers } from '../../testing/callback-helpers';
import { CommandFailure } from '../../types/CommandFailure';
import { payCost, type PayCostResult } from './payCost';

const send = WebClient.instance.protobuf.sendGameCommand as Mock;
const { getLastSendOpts } = makeCallbackHelpers(send, 3);
const gameId = 4;

function payAndCapture(params: Parameters<typeof payCost>[1]) {
  const results: PayCostResult[] = [];
  payCost(gameId, params, (r) => results.push(r));
  return results;
}

describe('payCost', () => {
  beforeEach(() => {
    send.mockClear();
  });

  it('sends Command_PayCost for the card with no payment by default', () => {
    payCost(gameId, { cardId: 7 }, () => {});
    expect(send).toHaveBeenCalledWith(
      gameId,
      Command_PayCost_ext,
      expect.objectContaining({ cardId: 7, sources: [] }),
      expect.objectContaining({ responseExt: Response_PayCost_ext }),
    );
    expect(send.mock.calls[0][2].payment).toBeUndefined();
  });

  it('sends kicks and buyback when chosen', () => {
    payCost(gameId, { cardId: 7, kicks: 2, buyback: true }, () => {});
    expect(send.mock.calls[0][2]).toEqual(expect.objectContaining({ kicks: 2, buyback: true }));
  });

  it('sends alt_cost when chosen and reads alt_cost_paid', () => {
    payCost(gameId, { cardId: 7, altCost: true }, () => {});
    expect(send.mock.calls[0][2]).toEqual(expect.objectContaining({ altCost: true }));
    const results: PayCostResult[] = [];
    payCost(gameId, { cardId: 7, preview: true, altCost: true }, (r) => results.push(r));
    const resp = create(Response_PayCostSchema, { altCostPaid: true, cost: '' });
    getLastSendOpts().onSuccess(resp);
    expect(results[0]).toEqual({ status: 'plan', plan: expect.objectContaining({ altCostPaid: true }) });
  });

  it('always says it understands a restriction refusal, and sends force only when asked', () => {
    payCost(gameId, { cardId: 7, payment: { g: 2 } }, () => {});
    expect(send.mock.calls[0][2]).toEqual(expect.objectContaining({ understandsRestrictionRefusal: true }));
    expect(send.mock.calls[0][2].force).toBeFalsy();
    payCost(gameId, { cardId: 7, payment: { g: 2 }, force: true }, () => {});
    expect(send.mock.calls[1][2]).toEqual(expect.objectContaining({ force: true, understandsRestrictionRefusal: true }));
  });

  it('reads restriction refusals and the restricted pool', () => {
    const results = payAndCapture({ cardId: 7, payment: { g: 2 } });
    getLastSendOpts().onSuccess(create(Response_PayCostSchema, {
      paid: false,
      restrictionRefusals: ['2 G from Ancient Ziggurat pay only for creature spells'],
      restrictedPool: { g: 2 },
    }));
    expect(results[0]).toEqual({
      status: 'plan',
      plan: expect.objectContaining({
        paid: false,
        restrictionRefusals: ['2 G from Ancient Ziggurat pay only for creature spells'],
        restrictedPool: { w: 0, u: 0, b: 0, r: 0, g: 2, c: 0 },
      }),
    });
  });

  it('sends preview, payment, life and sources', () => {
    payCost(gameId, {
      cardId: 7,
      preview: true,
      zone: 'hand',
      activeFace: 'Front',
      payment: { w: 1, c: 2 },
      life: 2,
      sources: [{ cardId: 3, choice: ['G'] }],
    }, () => {});
    expect(send).toHaveBeenCalledWith(
      gameId,
      Command_PayCost_ext,
      expect.objectContaining({
        cardId: 7,
        preview: true,
        zone: 'hand',
        activeFace: 'Front',
        life: 2,
        payment: expect.objectContaining({ w: 1, c: 2, u: 0 }),
        sources: [expect.objectContaining({ cardId: 3, abilityIndex: 0, choice: ['G'] })],
      }),
      expect.anything(),
    );
  });

  it('sends abilityKey inside sources when set, and never invents it', () => {
    payCost(gameId, {
      cardId: 7,
      sources: [{ cardId: 3, abilityIndex: 2, abilityKey: 'add-ability:3:2', choice: ['G'] }],
    }, () => {});
    expect(send.mock.calls[0][2].sources).toEqual([
      expect.objectContaining({ cardId: 3, abilityIndex: 2, abilityKey: 'add-ability:3:2', choice: ['G'] }),
    ]);
    payCost(gameId, { cardId: 7, sources: [{ cardId: 4 }] }, () => {});
    // Unset stays the proto default: the server reads "" as no granted ability.
    expect(send.mock.calls[1][2].sources[0].abilityKey).toBe('');
  });

  it('turns the response into a plan with the cost, pool, spend and sources', () => {
    const results = payAndCapture({ cardId: 7, preview: true });
    getLastSendOpts().onSuccess(create(Response_PayCostSchema, {
      status: Response_PayCost_Status.NEEDS_CHOICE,
      cost: '2 W',
      commanderTax: 2,
      pool: { w: 1, g: 2 },
      spend: { w: 1, g: 2 },
      issues: ['pool holds extra'],
      sources: [{ cardId: 5, cardName: 'Forest', abilityIndex: 0, produces: 'G', choose: false, amount: 1 }],
      needsTap: true,
    }));
    expect(results).toHaveLength(1);
    const result = results[0];
    expect(result.status).toBe('plan');
    if (result.status !== 'plan') {
      return;
    }
    expect(result.plan).toMatchObject({
      status: 'needsChoice',
      paid: false,
      cost: '2 W',
      baseCost: '2 W',
      commanderTax: 2,
      pool: { w: 1, u: 0, b: 0, r: 0, g: 2, c: 0 },
      spend: { w: 1, g: 2 },
      issues: ['pool holds extra'],
      needsTap: true,
      sources: [{ cardId: 5, cardName: 'Forest', produces: 'G', choose: false, amount: 1 }],
    });
  });

  it('keeps abilityKey per source and omits it when absent', () => {
    const results = payAndCapture({ cardId: 7, preview: true });
    getLastSendOpts().onSuccess(create(Response_PayCostSchema, {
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
    }));
    const result = results[0];
    expect(result.status).toBe('plan');
    if (result.status !== 'plan') {
      return;
    }
    expect(result.plan.sources[0]).not.toHaveProperty('abilityKey');
    expect(result.plan.sources[1]).toMatchObject({ cardId: 6, abilityKey: 'add-ability:6:1' });
  });

  it.each([
    [Response_PayCost_Status.FORCED, 'forced'],
    [Response_PayCost_Status.INSUFFICIENT, 'insufficient'],
    [Response_PayCost_Status.UNSUPPORTED, 'unsupported'],
  ])('maps status %s to %s', (status, expected) => {
    const results = payAndCapture({ cardId: 7 });
    getLastSendOpts().onSuccess(create(Response_PayCostSchema, { status, paid: true }));
    expect(results[0]).toMatchObject({ status: 'plan', plan: { status: expected, paid: true } });
  });

  it('reports an unknown command (older server) as unsupported', () => {
    const results = payAndCapture({ cardId: 7 });
    const raw = create(ResponseSchema, { responseCode: Response_ResponseCode.RespInvalidCommand });
    getLastSendOpts().onError(raw.responseCode, raw);
    expect(results).toEqual([{ status: 'unsupported' }]);
  });

  it('reports any other refusal as refused', () => {
    const results = payAndCapture({ cardId: 7 });
    const raw = create(ResponseSchema, { responseCode: Response_ResponseCode.RespContextError });
    getLastSendOpts().onError(raw.responseCode, raw);
    expect(results).toEqual([{ status: 'refused' }]);
  });

  it('reports a transport failure as refused, never as unsupported', () => {
    const results = payAndCapture({ cardId: 7 });
    const raw = create(ResponseSchema, { responseCode: Response_ResponseCode.RespNotConnected });
    getLastSendOpts().onError(raw.responseCode, raw, CommandFailure.Timeout);
    expect(results).toEqual([{ status: 'refused', failure: CommandFailure.Timeout }]);
  });

  it('sends x and reads x_paid back', () => {
    const results = payAndCapture({ cardId: 7, preview: true, x: 3 });
    expect(send.mock.calls[0][2]).toEqual(expect.objectContaining({ cardId: 7, x: 3 }));
    getLastSendOpts().onSuccess(create(Response_PayCostSchema, { status: Response_PayCost_Status.FORCED, cost: '3 U', xPaid: 3 }));
    expect(results[0]).toMatchObject({ status: 'plan', plan: { xPaid: 3 } });
  });

  it('leaves xPaid absent when the server sent none', () => {
    const results = payAndCapture({ cardId: 7 });
    getLastSendOpts().onSuccess(create(Response_PayCostSchema, { status: Response_PayCost_Status.FORCED }));
    expect(results[0]).toMatchObject({ status: 'plan' });
    expect((results[0] as { plan: object }).plan).not.toHaveProperty('xPaid');
  });

  it('keeps xPaid when the server sent 0', () => {
    const results = payAndCapture({ cardId: 7 });
    getLastSendOpts().onSuccess(create(Response_PayCostSchema, { status: Response_PayCost_Status.FORCED, xPaid: 0 }));
    expect((results[0] as { plan: object }).plan).toHaveProperty('xPaid', 0);
  });

  it('sends castOption only when passed', () => {
    payCost(gameId, { cardId: 7, castOption: 'alt:0' }, () => {});
    payCost(gameId, { cardId: 7 }, () => {});
    payCost(gameId, { cardId: 7, castOption: '' }, () => {});

    expect(isFieldSet(send.mock.calls[0][2], Command_PayCostSchema.field.castOption)).toBe(true);
    expect(send.mock.calls[0][2].castOption).toBe('alt:0');
    expect(isFieldSet(send.mock.calls[1][2], Command_PayCostSchema.field.castOption)).toBe(false);
    expect(isFieldSet(send.mock.calls[2][2], Command_PayCostSchema.field.castOption)).toBe(false);
  });

  it('reads cast_option back only when the server sent it', () => {
    const results = payAndCapture({ cardId: 7 });
    getLastSendOpts().onSuccess(create(Response_PayCostSchema, { castOption: 'alt:0' }));
    getLastSendOpts().onSuccess(create(Response_PayCostSchema, {}));
    expect(results[0]).toMatchObject({ status: 'plan', plan: { castOption: 'alt:0' } });
    expect((results[1] as { plan: object }).plan).not.toHaveProperty('castOption');
  });

  it('prefers the base cost the server sent over the effective cost', () => {
    const results = payAndCapture({ cardId: 7 });
    getLastSendOpts().onSuccess(create(Response_PayCostSchema, { baseCost: '1 W', cost: '3 W' }));
    expect(results[0]).toMatchObject({ status: 'plan', plan: { baseCost: '1 W', cost: '3 W' } });
  });

  it('maps adjustments, keeping their defaults', () => {
    const results = payAndCapture({ cardId: 7 });
    getLastSendOpts().onSuccess(create(Response_PayCostSchema, {
      adjustments: [
        { cardId: 3, cardName: 'Thalia', raise: true },
        {},
      ],
    }));
    expect((results[0] as { plan: { adjustments: unknown[] } }).plan.adjustments).toEqual([
      { cardId: 3, cardName: 'Thalia', raise: true },
      { cardId: -1, cardName: '', raise: false },
    ]);
  });

  it('fills the source defaults and reads the kicked and buyback flags', () => {
    const results = payAndCapture({ cardId: 7 });
    // A plain object leaves the optional source fields unset, unlike create() (which fills 0).
    getLastSendOpts().onSuccess({
      sources: [{}],
      kicksPaid: 2,
      buybackPaid: true,
      reasons: [],
      issues: [],
      restrictionRefusals: [],
      adjustments: [],
    });
    const plan = (results[0] as { plan: Record<string, unknown> }).plan;
    expect(plan.sources).toEqual([
      { cardId: -1, cardName: '', abilityIndex: 0, produces: '', choose: false, amount: 1 },
    ]);
    expect(plan).toMatchObject({ kicksPaid: 2, buybackPaid: true });
  });

  it('sends excludedSourceIds when provided', () => {
    payCost(gameId, { cardId: 7, preview: true, excludedSourceIds: [11, 22] }, () => {});
    expect(send.mock.calls[0][2].excludedSourceIds).toEqual([11, 22]);
  });

  it('decodes autoTap plan when present and leaves it absent otherwise', () => {
    const withoutAutoTap = payAndCapture({ cardId: 7, preview: true });
    getLastSendOpts().onSuccess(create(Response_PayCostSchema, { status: Response_PayCost_Status.INSUFFICIENT }));
    expect((withoutAutoTap[0] as { plan: object }).plan).not.toHaveProperty('autoTap');

    const withAutoTap = payAndCapture({ cardId: 7, preview: true });
    getLastSendOpts().onSuccess(create(Response_PayCostSchema, {
      status: Response_PayCost_Status.INSUFFICIENT,
      autoTap: {
        feasible: true,
        steps: [
          {
            cardId: 5,
            cardName: 'Forest',
            abilityIndex: 0,
            choice: [],
            produced: 'G',
            lifeLoss: 0,
            restricted: false,
          },
          {
            cardId: 6,
            cardName: 'Llanowar Wastes',
            abilityIndex: 1,
            abilityKey: 'add-ability:6:1',
            choice: ['B'],
            produced: 'B',
            lifeLoss: 1,
            restricted: true,
          },
        ],
        spend: { b: 1, g: 1 },
        life: 0,
        tapLifeLoss: 1,
        excess: { c: 0 },
        warnings: ['Tapping Llanowar Wastes deals 1 damage'],
        hasManualOnlySources: true,
      },
    }));
    expect(withAutoTap[0]).toEqual({
      status: 'plan',
      plan: expect.objectContaining({
        autoTap: {
          feasible: true,
          steps: [
            {
              cardId: 5,
              cardName: 'Forest',
              abilityIndex: 0,
              choice: [],
              produced: 'G',
              lifeLoss: 0,
              restricted: false,
            },
            {
              cardId: 6,
              cardName: 'Llanowar Wastes',
              abilityIndex: 1,
              abilityKey: 'add-ability:6:1',
              choice: ['B'],
              produced: 'B',
              lifeLoss: 1,
              restricted: true,
            },
          ],
          spend: { w: 0, u: 0, b: 1, r: 0, g: 1, c: 0 },
          life: 0,
          tapLifeLoss: 1,
          excess: { w: 0, u: 0, b: 0, r: 0, g: 0, c: 0 },
          warnings: ['Tapping Llanowar Wastes deals 1 damage'],
          hasManualOnlySources: true,
        },
      }),
    });
  });

  it('fills autoTap defaults when optional fields are omitted', () => {
    const results = payAndCapture({ cardId: 7, preview: true, excludedSourceIds: [] });
    expect(send.mock.calls[0][2].excludedSourceIds).toEqual([]);
    getLastSendOpts().onSuccess({
      sources: [],
      reasons: [],
      issues: [],
      restrictionRefusals: [],
      adjustments: [],
      autoTap: {
        steps: [{ choice: [] }],
        warnings: [],
      },
    });
    const plan = (results[0] as { plan: Record<string, unknown> }).plan;
    expect(plan.autoTap).toEqual({
      feasible: false,
      steps: [
        {
          cardId: -1,
          cardName: '',
          abilityIndex: 0,
          choice: [],
          produced: '',
          lifeLoss: 0,
          restricted: false,
        },
      ],
      spend: { w: 0, u: 0, b: 0, r: 0, g: 0, c: 0 },
      life: 0,
      tapLifeLoss: 0,
      excess: { w: 0, u: 0, b: 0, r: 0, g: 0, c: 0 },
      warnings: [],
      hasManualOnlySources: false,
    });
  });

  it('maps C2 hasXCost, costParts, baseCostParts, issueDetails, and restrictionRefusalDetails', () => {
    const results = payAndCapture({ cardId: 7, preview: true });
    getLastSendOpts().onSuccess(create(Response_PayCostSchema, {
      status: Response_PayCost_Status.INSUFFICIENT,
      cost: '1 B Discard<1/Card>',
      baseCost: 'X B Discard<1/Card>',
      hasXCost: true,
      costParts: [
        { kind: ServerInfo_CostPart_Kind.MANA, manaShards: ['1', 'B'], raw: '1 B', text: '{1}{B}' },
        { kind: ServerInfo_CostPart_Kind.DISCARD, amount: 1, selector: 'Card', raw: 'Discard<1/Card>', text: 'Discard a card' },
      ],
      baseCostParts: [
        { kind: ServerInfo_CostPart_Kind.MANA, amountIsX: true, manaShards: ['X', 'B'], raw: 'X B', text: '{X}{B}' },
        { kind: ServerInfo_CostPart_Kind.DISCARD, amount: 1, selector: 'Card', raw: 'Discard<1/Card>', text: 'Discard a card' },
      ],
      issues: ['the pool is 1 mana short'],
      issueDetails: [{ code: 'mana.pool_short', args: ['1'], text: 'the pool is 1 mana short' }],
      restrictionRefusals: ['2 G from Ziggurat pay only for creature spells'],
      restrictionRefusalDetails: [
        {
          code: 'restriction.lot',
          args: ['2', 'G', 'Ziggurat', 'pay', 'creature spells'],
          text: '2 G from Ziggurat pay only for creature spells',
        },
      ],
    }));
    expect(results[0]).toEqual({
      status: 'plan',
      plan: expect.objectContaining({
        hasXCost: true,
        costParts: [
          expect.objectContaining({ kind: 'mana', manaShards: ['1', 'B'], text: '{1}{B}' }),
          expect.objectContaining({ kind: 'discard', amount: 1, selector: 'Card', text: 'Discard a card' }),
        ],
        baseCostParts: [
          expect.objectContaining({ kind: 'mana', amountIsX: true, manaShards: ['X', 'B'], text: '{X}{B}' }),
          expect.objectContaining({ kind: 'discard', amount: 1, selector: 'Card', text: 'Discard a card' }),
        ],
        issueDetails: [{ code: 'mana.pool_short', args: ['1'], text: 'the pool is 1 mana short' }],
        restrictionRefusalDetails: [
          {
            code: 'restriction.lot',
            args: ['2', 'G', 'Ziggurat', 'pay', 'creature spells'],
            text: '2 G from Ziggurat pay only for creature spells',
          },
        ],
      }),
    });
  });

  it('omits C2 optional fields when absent and preserves explicit hasXCost: false', () => {
    const results = payAndCapture({ cardId: 7 });
    getLastSendOpts().onSuccess(create(Response_PayCostSchema, { hasXCost: false }));
    const plan = (results[0] as { plan: Record<string, unknown> }).plan;
    expect(plan.hasXCost).toBe(false);
    expect(plan).not.toHaveProperty('costParts');
    expect(plan).not.toHaveProperty('baseCostParts');
    expect(plan).not.toHaveProperty('issueDetails');
    expect(plan).not.toHaveProperty('restrictionRefusalDetails');
  });
});
