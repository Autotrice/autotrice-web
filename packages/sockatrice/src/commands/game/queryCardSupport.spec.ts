vi.mock('../../WebClient');

import { create, isFieldSet } from '@bufbuild/protobuf';
import { WebClient } from '../../WebClient';
import {
  Command_QueryCardSupport_ext,
  Command_QueryCardSupportSchema,
  Response_CardSupport_ext,
  Response_CardSupport_SupportStatus,
  Response_CardSupportSchema,
  ServerInfo_CostPart_Kind,
} from '../../generated';
import { clearCardSupportCache, peekCardSupport, queryCardSupport, toCardSupport } from './queryCardSupport';
import { costPartsFromRawCost, resolveCostParts } from './costInfo';

type Options = { responseExt: unknown; onSuccess: (resp: unknown) => void; onError: (code: number) => void };

const send = () => vi.mocked(WebClient.instance.protobuf.sendGameCommand);
const lastOptions = () => send().mock.calls[send().mock.calls.length - 1][3] as unknown as Options;

const resp = (status: Response_CardSupport_SupportStatus, reasons: string[] = [], summary = '') =>
  create(Response_CardSupportSchema, { status, reasons, summary, faceNames: ['Face'] });

describe('queryCardSupport', () => {
  beforeEach(() => {
    clearCardSupportCache();
    send().mockReset();
  });

  it('sends Command_QueryCardSupport with a Response_CardSupport handler', () => {
    void queryCardSupport(5, { cardName: 'Fire // Ice', faceName: 'Ice' });
    expect(send()).toHaveBeenCalledWith(
      5,
      Command_QueryCardSupport_ext,
      expect.objectContaining({ cardName: 'Fire // Ice', faceName: 'Ice' }),
      expect.objectContaining({ responseExt: Response_CardSupport_ext }),
    );
  });

  it('omits face_name when no face is asked for', () => {
    void queryCardSupport(5, { cardName: 'Some Card' });
    const value = send().mock.calls[0][2] as { faceName?: string };
    expect(value.faceName ?? '').toBe('');
  });

  it('resolves the normalized verdict', async () => {
    const p = queryCardSupport(5, { cardName: 'Some Card' });
    lastOptions().onSuccess(resp(Response_CardSupport_SupportStatus.PARTIAL, ['api:Tap'], '1 of 2 abilities automated'));
    await expect(p).resolves.toEqual({
      status: 'partial', reasons: ['api:Tap'], summary: '1 of 2 abilities automated', faceNames: ['Face'],
      abilities: [], altCosts: [], tokens: [],
    });
  });

  it('maps the activated ability list', () => {
    const r = create(Response_CardSupportSchema, {
      status: Response_CardSupport_SupportStatus.PARTIAL,
      faceNames: ['Face'],
      abilities: [
        { abilityIndex: 1, text: 'Draw a card.', cost: '2 T', isManaAbility: false, automated: true },
        { abilityIndex: 3, text: 'Add G.', isManaAbility: true, isCycling: false, automated: false, reason: 'mana ability' },
      ],
    });
    expect(toCardSupport(r).abilities).toEqual([
      {
        index: 1,
        text: 'Draw a card.',
        cost: '2 T',
        costParts: [
          { kind: 'mana', amount: 2, amountIsX: false, manaShards: ['2'], selector: '', description: '', raw: '2', text: '' },
          { kind: 'tap', amount: 0, amountIsX: false, manaShards: [], selector: '', description: '', raw: 'T', text: '' },
        ],
        isManaAbility: false,
        isCycling: false,
        zone: 'table',
        abilityKey: '',
        automated: true,
        reason: '',
      },
      {
        index: 3, text: 'Add G.', cost: '', isManaAbility: true, isCycling: false,
        zone: 'table', abilityKey: '', automated: false, reason: 'mana ability',
      },
    ]);
  });

  it('maps the activation zone and granted ability key, defaulting to table and empty', () => {
    const r = create(Response_CardSupportSchema, {
      status: Response_CardSupport_SupportStatus.AUTOMATED,
      abilities: [
        { abilityIndex: 0, text: 'Unearth {2}{B}', automated: true },
        { abilityIndex: 1, text: 'Suspend 2', automated: true },
      ],
    });
    // The pinned proto predates these fields; assign them as a newer server sends them.
    Object.assign(r.abilities[0], { zone: 'grave', abilityKey: 'G:1:2:AB' });
    expect(toCardSupport(r).abilities).toEqual([
      expect.objectContaining({ index: 0, zone: 'grave', abilityKey: 'G:1:2:AB' }),
      expect.objectContaining({ index: 1, zone: 'table', abilityKey: '' }),
    ]);
  });

  it('maps the advertised alternative costs', () => {
    const r = create(Response_CardSupportSchema, {
      status: Response_CardSupport_SupportStatus.AUTOMATED,
      altCosts: [
        { index: 0, text: 'Pay 1 life and exile a blue card.', cost: 'PayLife<1> ExileFromHand<1/Card.Blue+Other>', automated: true },
        { index: 1, text: 'Alternative cost: 0', cost: '0', automated: false, reason: 'unreadable' },
      ],
    });
    expect(toCardSupport(r).altCosts).toEqual([
      {
        index: 0,
        text: 'Pay 1 life and exile a blue card.',
        cost: 'PayLife<1> ExileFromHand<1/Card.Blue+Other>',
        automated: true,
        reason: '',
      },
      { index: 1, text: 'Alternative cost: 0', cost: '0', automated: false, reason: 'unreadable' },
    ]);
  });

  it('maps an alternative cost\'s option, kind and zone', () => {
    const r = resp(Response_CardSupport_SupportStatus.PARTIAL);
    Object.assign(r, { altCosts: [{ index: 0, option: 'alt:0', kind: 'flashback', zone: 'grave' }] });
    expect(toCardSupport(r).altCosts).toEqual([expect.objectContaining({ option: 'alt:0', kind: 'flashback', zone: 'grave' })]);
  });

  it('maps the tokens the card can make and drops entries without a script', () => {
    const r = create(Response_CardSupportSchema, {
      status: Response_CardSupport_SupportStatus.AUTOMATED,
      tokens: [
        {
          script: 'g_0_2_plant_defender', name: 'Plant Token', color: 'g', pt: '0/2', annotation: 'Defender',
          types: 'Creature Plant Defender',
        },
        { name: 'No script' },
        { script: 'c_a_treasure_sac' },
      ],
    });
    expect(toCardSupport(r).tokens).toEqual([
      {
        script: 'g_0_2_plant_defender', name: 'Plant Token', color: 'g', pt: '0/2', annotation: 'Defender',
        types: 'Creature Plant Defender',
      },
      { script: 'c_a_treasure_sac', name: '', color: '', pt: '', annotation: '', types: '' },
    ]);
    expect(toCardSupport(resp(Response_CardSupport_SupportStatus.MANUAL)).tokens).toEqual([]);
  });

  it('maps every status', () => {
    expect(toCardSupport(resp(Response_CardSupport_SupportStatus.AUTOMATED)).status).toBe('automated');
    expect(toCardSupport(resp(Response_CardSupport_SupportStatus.PARTIAL)).status).toBe('partial');
    expect(toCardSupport(resp(Response_CardSupport_SupportStatus.MANUAL)).status).toBe('manual');
    expect(toCardSupport(resp(Response_CardSupport_SupportStatus.NO_SCRIPT)).status).toBe('no_script');
  });

  it('falls back to no_script for an unknown status', () => {
    const r = resp(Response_CardSupport_SupportStatus.AUTOMATED);
    (r as unknown as { status: number }).status = 99;
    expect(toCardSupport(r).status).toBe('no_script');
  });

  it('defaults every optional ability and alt-cost field', () => {
    const r = create(Response_CardSupportSchema, {
      status: Response_CardSupport_SupportStatus.AUTOMATED,
      abilities: [{}],
      altCosts: [{}],
    });
    const support = toCardSupport(r);
    expect(support.abilities).toEqual([{
      index: 0, text: '', cost: '', isManaAbility: false, isCycling: false,
      zone: 'table', abilityKey: '', automated: false, reason: '',
    }]);
    expect(support.altCosts).toEqual([{ index: 0, text: '', cost: '', automated: false, reason: '' }]);
  });

  it('caches per (card, face) for the session and shares in-flight queries', async () => {
    const a = queryCardSupport(5, { cardName: 'Some Card' });
    const b = queryCardSupport(7, { cardName: 'Some Card' });
    expect(b).toBe(a);
    expect(send()).toHaveBeenCalledTimes(1);
    lastOptions().onSuccess(resp(Response_CardSupport_SupportStatus.AUTOMATED));
    await a;
    void queryCardSupport(5, { cardName: 'Some Card' });
    expect(send()).toHaveBeenCalledTimes(1);
    void queryCardSupport(5, { cardName: 'Some Card', faceName: 'Back' });
    expect(send()).toHaveBeenCalledTimes(2);
  });

  it('does not cache failures', async () => {
    const p = queryCardSupport(5, { cardName: 'Some Card' });
    lastOptions().onError(1);
    await expect(p).resolves.toBeNull();
    expect(peekCardSupport({ cardName: 'Some Card' })).toBeUndefined();
    void queryCardSupport(5, { cardName: 'Some Card' });
    expect(send()).toHaveBeenCalledTimes(2);
  });

  it('handles a synchronous failure (no socket) without caching it', async () => {
    send().mockImplementationOnce((_g, _e, _v, opts) => (opts as unknown as Options).onError(1));
    await expect(queryCardSupport(5, { cardName: 'Some Card' })).resolves.toBeNull();
    expect(peekCardSupport({ cardName: 'Some Card' })).toBeUndefined();
  });

  it('clearCardSupportCache drops cached verdicts', () => {
    void queryCardSupport(5, { cardName: 'Some Card' });
    expect(peekCardSupport({ cardName: 'Some Card' })).toBeDefined();
    clearCardSupportCache();
    expect(peekCardSupport({ cardName: 'Some Card' })).toBeUndefined();
  });

  it('sends cardId including 0 and omits cardId when undefined', () => {
    void queryCardSupport(5, { cardName: 'Some Card' });
    const withoutId = send().mock.calls[0][2] as ReturnType<typeof create<typeof Command_QueryCardSupportSchema>>;
    expect(isFieldSet(withoutId, Command_QueryCardSupportSchema.field.cardId)).toBe(false);

    void queryCardSupport(5, { cardName: 'Some Card', cardId: 0 });
    const withZero = send().mock.calls[1][2] as ReturnType<typeof create<typeof Command_QueryCardSupportSchema>>;
    expect(isFieldSet(withZero, Command_QueryCardSupportSchema.field.cardId)).toBe(true);
    expect(withZero.cardId).toBe(0);

    void queryCardSupport(5, { cardName: 'Some Card', cardId: 42 });
    const withId = send().mock.calls[2][2] as ReturnType<typeof create<typeof Command_QueryCardSupportSchema>>;
    expect(isFieldSet(withId, Command_QueryCardSupportSchema.field.cardId)).toBe(true);
    expect(withId.cardId).toBe(42);
  });

  it('bypasses cache for cardId queries and keeps by-name cache isolated', async () => {
    const first = queryCardSupport(5, { cardName: 'Some Card', cardId: 10 });
    const second = queryCardSupport(5, { cardName: 'Some Card', cardId: 10 });
    expect(second).not.toBe(first);
    expect(send()).toHaveBeenCalledTimes(2);
    expect(peekCardSupport({ cardName: 'Some Card', cardId: 10 })).toBeUndefined();
    expect(peekCardSupport({ cardName: 'Some Card' })).toBeUndefined();

    lastOptions().onSuccess(resp(Response_CardSupport_SupportStatus.PARTIAL, [], 'granted'));
    (send().mock.calls[0][3] as unknown as Options).onSuccess(
      resp(Response_CardSupport_SupportStatus.AUTOMATED, [], 'granted first'),
    );
    await expect(first).resolves.toMatchObject({ status: 'automated', summary: 'granted first' });
    await expect(second).resolves.toMatchObject({ status: 'partial', summary: 'granted' });

    const byName = queryCardSupport(5, { cardName: 'Some Card' });
    expect(send()).toHaveBeenCalledTimes(3);
    lastOptions().onSuccess(resp(Response_CardSupport_SupportStatus.NO_SCRIPT, [], 'base'));
    await expect(byName).resolves.toMatchObject({ status: 'no_script', summary: 'base' });
  });

  it('maps C2 costParts, hasSacrificeCost, hasXCost on abilities and costParts on altCosts', () => {
    const r = create(Response_CardSupportSchema, {
      status: Response_CardSupport_SupportStatus.PARTIAL,
      abilities: [
        {
          abilityIndex: 0,
          text: 'Draw a card.',
          cost: 'X T Sac<1/Creature>',
          isManaAbility: false,
          automated: true,
          hasSacrificeCost: true,
          hasXCost: true,
          costParts: [
            { kind: ServerInfo_CostPart_Kind.MANA, amountIsX: true, manaShards: ['X'], raw: 'X', text: '{X}' },
            { kind: ServerInfo_CostPart_Kind.TAP, text: '{T}' },
            {
              kind: ServerInfo_CostPart_Kind.SACRIFICE,
              amount: 1,
              selector: 'Creature',
              raw: 'Sac<1/Creature>',
              text: 'Sacrifice a creature',
            },
          ],
        },
        {
          abilityIndex: 1,
          text: 'Add {G}.',
          cost: 'T',
          isManaAbility: true,
          automated: false,
          hasSacrificeCost: false,
          hasXCost: false,
          costParts: [{ kind: ServerInfo_CostPart_Kind.TAP, text: '{T}' }],
        },
      ],
      altCosts: [
        {
          index: 0,
          text: 'Pay 1 life.',
          cost: 'PayLife<1>',
          automated: true,
          costParts: [{ kind: ServerInfo_CostPart_Kind.PAY_LIFE, amount: 1, raw: 'PayLife<1>', text: 'Pay 1 life' }],
        },
      ],
    });
    const support = toCardSupport(r);
    expect(support.abilities[0]).toMatchObject({
      hasSacrificeCost: true,
      hasXCost: true,
      costParts: [
        { kind: 'mana', amount: 0, amountIsX: true, manaShards: ['X'], selector: '', description: '', raw: 'X', text: '{X}' },
        { kind: 'tap', amount: 0, amountIsX: false, manaShards: [], selector: '', description: '', raw: '', text: '{T}' },
        {
          kind: 'sacrifice',
          amount: 1,
          amountIsX: false,
          manaShards: [],
          selector: 'Creature',
          description: '',
          raw: 'Sac<1/Creature>',
          text: 'Sacrifice a creature',
        },
      ],
    });
    expect(support.abilities[1]).toMatchObject({
      hasSacrificeCost: false,
      hasXCost: false,
      costParts: [{ kind: 'tap', text: '{T}' }],
    });
    expect(support.altCosts[0].costParts).toEqual([
      {
        kind: 'payLife',
        amount: 1,
        amountIsX: false,
        manaShards: [],
        selector: '',
        description: '',
        raw: 'PayLife<1>',
        text: 'Pay 1 life',
      },
    ]);
  });

  it('populates fallback costParts from raw cost when an older server omits costParts', () => {
    const r = create(Response_CardSupportSchema, {
      status: Response_CardSupport_SupportStatus.AUTOMATED,
      abilities: [
        { abilityIndex: 0, text: 'Add a counter.', cost: '4', automated: true },
        { abilityIndex: 1, text: 'Ping.', cost: '{T}', automated: true },
        { abilityIndex: 2, text: 'Draw X.', cost: 'X T', automated: true },
        { abilityIndex: 3, text: 'Drain X.', cost: '{X}', automated: true },
        { abilityIndex: 4, text: 'Ultimate.', cost: 'SubCounter<X/LOYALTY>', automated: true },
        { abilityIndex: 5, text: 'Plus one.', cost: 'AddCounter<1/LOYALTY>', automated: true },
        { abilityIndex: 6, text: 'Add {C}{C}.', cost: 'Sac<1/Creature>', isManaAbility: true },
        { abilityIndex: 7, text: 'Filter.', cost: 'RW T', isManaAbility: true },
        { abilityIndex: 8, text: 'Zero cost.', cost: '0', automated: true },
        { abilityIndex: 9, text: 'Hidden flag.', cost: 'Mandatory', automated: true },
        { abilityIndex: 10, text: 'Free.', cost: '', automated: true },
      ],
    });
    const abilities = toCardSupport(r).abilities;
    expect(abilities[0].costParts).toEqual([
      { kind: 'mana', amount: 4, amountIsX: false, manaShards: ['4'], selector: '', description: '', raw: '4', text: '' },
    ]);
    expect(abilities[1].costParts).toEqual([
      { kind: 'tap', amount: 0, amountIsX: false, manaShards: [], selector: '', description: '', raw: '{T}', text: '' },
    ]);
    expect(abilities[2].costParts).toEqual([
      { kind: 'mana', amount: 0, amountIsX: true, manaShards: ['X'], selector: '', description: '', raw: 'X', text: '' },
      { kind: 'tap', amount: 0, amountIsX: false, manaShards: [], selector: '', description: '', raw: 'T', text: '' },
    ]);
    expect(abilities[3].costParts).toEqual([
      { kind: 'mana', amount: 0, amountIsX: true, manaShards: ['X'], selector: '', description: '', raw: '{X}', text: '' },
    ]);
    expect(abilities[4].costParts).toEqual([
      {
        kind: 'subCounter',
        amount: 0,
        amountIsX: true,
        manaShards: [],
        selector: 'LOYALTY',
        description: '',
        raw: 'SubCounter<X/LOYALTY>',
        text: '',
      },
    ]);
    expect(abilities[5].costParts).toEqual([
      {
        kind: 'addCounter',
        amount: 1,
        amountIsX: false,
        manaShards: [],
        selector: 'LOYALTY',
        description: '',
        raw: 'AddCounter<1/LOYALTY>',
        text: '',
      },
    ]);
    expect(abilities[6].costParts).toEqual([
      {
        kind: 'sacrifice',
        amount: 1,
        amountIsX: false,
        manaShards: [],
        selector: 'Creature',
        description: '',
        raw: 'Sac<1/Creature>',
        text: '',
      },
    ]);
    expect(abilities[7].costParts).toEqual([
      { kind: 'mana', amount: 0, amountIsX: false, manaShards: ['RW'], selector: '', description: '', raw: 'RW', text: '' },
      { kind: 'tap', amount: 0, amountIsX: false, manaShards: [], selector: '', description: '', raw: 'T', text: '' },
    ]);
    expect(abilities[8].costParts).toEqual([
      { kind: 'mana', amount: 0, amountIsX: false, manaShards: ['0'], selector: '', description: '', raw: '0', text: '' },
    ]);
    expect(abilities[9].costParts).toEqual([
      { kind: 'other', amount: 0, amountIsX: false, manaShards: [], selector: '', description: '', raw: 'Mandatory', text: '' },
    ]);
    expect(abilities[10].costParts).toBeUndefined();
    expect(costPartsFromRawCost('   ')).toBeUndefined();
    expect(costPartsFromRawCost('3RG')).toEqual([
      { kind: 'mana', amount: 0, amountIsX: false, manaShards: ['3RG'], selector: '', description: '', raw: '3RG', text: '' },
    ]);
    const serverParts = [{
      kind: 'tap' as const, amount: 0, amountIsX: false, manaShards: [], selector: '', description: '', raw: 'T', text: '{T}',
    }];
    expect(resolveCostParts({ cost: '4', costParts: serverParts })).toBe(serverParts);
    expect(resolveCostParts({ cost: '4' })).toHaveLength(1);
    expect(resolveCostParts({ cost: '4', costParts: [] })).toHaveLength(1);
  });
});
