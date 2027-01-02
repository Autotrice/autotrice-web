vi.mock('../../WebClient');

import type { Mock } from 'vitest';
import { create, setExtension } from '@bufbuild/protobuf';
import { WebClient } from '../../WebClient';
import {
  Command_TapForMana_ext,
  Command_UndoMana_ext,
  Response_ResponseCode,
  Response_TapForMana_ext,
  Response_TapForMana_OptionSchema,
  Response_TapForManaSchema,
  ResponseSchema,
  ServerInfo_CostPart_Kind,
  ServerInfo_ManaPoolSchema,
} from '../../generated';
import { makeCallbackHelpers } from '../../testing/callback-helpers';
import { CommandFailure } from '../../types/CommandFailure';
import { lettersOfManaPool, manaPoolOfLetters, tapForMana, type TapForManaResult } from './tapForMana';
import { undoMana } from './undoMana';

const send = WebClient.instance.protobuf.sendGameCommand as Mock;
const { getLastSendOpts } = makeCallbackHelpers(send, 3);
const gameId = 4;

function refusal(code: Response_ResponseCode, reason: string) {
  const raw = create(ResponseSchema, { responseCode: code });
  setExtension(raw, Response_TapForMana_ext, create(Response_TapForManaSchema, { reason }));
  return raw;
}

function tapAndCapture(params: Parameters<typeof tapForMana>[1]) {
  const results: TapForManaResult[] = [];
  tapForMana(gameId, params, (r) => results.push(r));
  return results;
}

describe('tapForMana', () => {
  beforeEach(() => {
    send.mockClear();
  });

  it('sends Command_TapForMana with the card, ability index and choice', () => {
    tapForMana(gameId, { cardId: 12, abilityIndex: 1, choice: ['G', 'G'] }, () => {});
    expect(send).toHaveBeenCalledWith(
      gameId,
      Command_TapForMana_ext,
      expect.objectContaining({ cardId: 12, abilityIndex: 1, choice: ['G', 'G'] }),
      expect.objectContaining({ responseExt: Response_TapForMana_ext }),
    );
  });

  it('defaults to the first ability and no choice', () => {
    tapForMana(gameId, { cardId: 3 }, () => {});
    expect(send).toHaveBeenCalledWith(
      gameId,
      Command_TapForMana_ext,
      expect.objectContaining({ cardId: 3, abilityIndex: 0, choice: [] }),
      expect.anything(),
    );
  });

  it('reports done with the amount added', () => {
    const results = tapAndCapture({ cardId: 3 });
    getLastSendOpts().onSuccess(create(Response_TapForManaSchema, { amount: 2, restrictionNotTracked: true }));
    expect(results).toEqual([{ status: 'done', amount: 2, restrictionNotTracked: true }]);
  });

  it('reports needsChoice with the server options', () => {
    const results = tapAndCapture({ cardId: 3 });
    getLastSendOpts().onSuccess(create(Response_TapForManaSchema, {
      needsChoice: true, options: ['W', 'U'], amount: 1, abilityIndex: 0,
    }));
    expect(results).toEqual([{ status: 'needsChoice', abilityIndex: 0, options: ['W', 'U'], amount: 1 }]);
  });

  it('reports the card id, 0 included, when the server sends one', () => {
    const results = tapAndCapture({ cardId: 3 });
    getLastSendOpts().onSuccess(create(Response_TapForManaSchema, { amount: 1, cardId: 0 }));
    getLastSendOpts().onSuccess(create(Response_TapForManaSchema, { needsChoice: true, options: ['W'], cardId: 3 }));
    expect(results).toEqual([
      expect.objectContaining({ status: 'done', cardId: 0 }),
      expect.objectContaining({ status: 'needsChoice', cardId: 3 }),
    ]);
  });

  it('includes per-option detailedOptions with secondary effects when provided by the server', () => {
    const results = tapAndCapture({ cardId: 3, abilityIndex: -1 });
    getLastSendOpts().onSuccess(create(Response_TapForManaSchema, {
      needsChoice: true,
      options: ['C', 'U', 'R'],
      amount: 1,
      abilityIndex: 0,
      detailedOptions: [
        create(Response_TapForMana_OptionSchema, { abilityIndex: 0, mana: 'C', amount: 1 }),
        create(Response_TapForMana_OptionSchema, { abilityIndex: 1, mana: 'U', amount: 1, selfDamage: 1 }),
        create(Response_TapForMana_OptionSchema, {
          abilityIndex: 1, mana: 'R', amount: 1, selfDamage: 1, lifeCost: 0, sacrificesSelf: false, triggerDamage: 0,
        }),
      ],
    }));
    expect(results).toEqual([{
      status: 'needsChoice',
      abilityIndex: 0,
      options: ['C', 'U', 'R'],
      amount: 1,
      detailedOptions: [
        { abilityIndex: 0, mana: 'C', amount: 1, selfDamage: 0, lifeCost: 0, sacrificesSelf: false, triggerDamage: 0 },
        { abilityIndex: 1, mana: 'U', amount: 1, selfDamage: 1, lifeCost: 0, sacrificesSelf: false, triggerDamage: 0 },
        { abilityIndex: 1, mana: 'R', amount: 1, selfDamage: 1, lifeCost: 0, sacrificesSelf: false, triggerDamage: 0 },
      ],
    }]);
  });

  it('sends the sacrifice pick and reports sacrifice candidates', () => {
    const results = tapAndCapture({ cardId: 7, abilityIndex: 1, sacrificeCardId: 42 });
    expect(send).toHaveBeenCalledWith(
      gameId,
      Command_TapForMana_ext,
      expect.objectContaining({ cardId: 7, abilityIndex: 1, sacrificeCardId: 42 }),
      expect.anything(),
    );
    getLastSendOpts().onSuccess(create(Response_TapForManaSchema, {
      needsChoice: true,
      amount: 2,
      abilityIndex: 1,
      options: ['B'],
      sacrificeCandidates: [42, 43],
      detailedOptions: [create(Response_TapForMana_OptionSchema, {
        abilityIndex: 1, mana: 'B', amount: 2, sacrificeCost: 'Creature',
      })],
    }));
    expect(results).toEqual([{
      status: 'needsChoice',
      abilityIndex: 1,
      options: ['B'],
      amount: 2,
      detailedOptions: [{
        abilityIndex: 1, mana: 'B', amount: 2, selfDamage: 0, lifeCost: 0, sacrificesSelf: false, triggerDamage: 0,
        sacrificeCost: 'Creature',
      }],
      sacrificeCandidates: [42, 43],
    }]);
  });

  // cockatrice-commander#1164: a Signet's {1} payable from {U} or {B}.
  it('sends the spend pick and reports the spend options as mana letters', () => {
    const results = tapAndCapture({ cardId: 7, abilityIndex: 0, spend: manaPoolOfLetters('B') });
    expect(send).toHaveBeenCalledWith(
      gameId,
      Command_TapForMana_ext,
      expect.objectContaining({ cardId: 7, spend: expect.objectContaining({ b: 1, u: 0 }) }),
      expect.anything(),
    );
    getLastSendOpts().onSuccess(create(Response_TapForManaSchema, {
      needsChoice: true,
      amount: 2,
      abilityIndex: 0,
      spendOptions: [create(ServerInfo_ManaPoolSchema, { u: 1 }), create(ServerInfo_ManaPoolSchema, { b: 1 })],
    }));
    expect(results).toEqual([{ status: 'needsChoice', abilityIndex: 0, options: [], amount: 2, spendOptions: ['U', 'B'] }]);
  });

  it('converts between pools and mana letters in WUBRGC order', () => {
    expect(lettersOfManaPool({ g: 1, u: 2, c: 1 })).toBe('UUGC');
    expect(manaPoolOfLetters('ub')).toEqual({ w: 0, u: 1, b: 1, r: 0, g: 0, c: 0 });
  });

  it('reports a FunctionNotAllowed refusal as unsupported, with the reason', () => {
    const results = tapAndCapture({ cardId: 3 });
    const raw = refusal(Response_ResponseCode.RespFunctionNotAllowed, 'no card script for this card');
    getLastSendOpts().onError(raw.responseCode, raw);
    expect(results).toEqual([{ status: 'unsupported', reason: 'no card script for this card' }]);
  });

  it('reports an unknown command (older server) as unsupported', () => {
    const results = tapAndCapture({ cardId: 3 });
    const raw = create(ResponseSchema, { responseCode: Response_ResponseCode.RespInvalidCommand });
    getLastSendOpts().onError(raw.responseCode, raw);
    expect(results).toEqual([{ status: 'unsupported', reason: '' }]);
  });

  it('reports any other refusal as refused', () => {
    const results = tapAndCapture({ cardId: 3 });
    const raw = refusal(Response_ResponseCode.RespContextError, 'it is already tapped');
    getLastSendOpts().onError(raw.responseCode, raw);
    expect(results).toEqual([{ status: 'refused', reason: 'it is already tapped' }]);
  });

  it('reports a transport failure as refused, never as unsupported', () => {
    const results = tapAndCapture({ cardId: 3 });
    const raw = create(ResponseSchema, { responseCode: Response_ResponseCode.RespNotConnected });
    getLastSendOpts().onError(raw.responseCode, raw, CommandFailure.Timeout);
    expect(results).toEqual([{ status: 'refused', reason: '', failure: CommandFailure.Timeout }]);
  });

  it('reports a FunctionNotAllowed refusal as refused when the transport failed', () => {
    const results = tapAndCapture({ cardId: 3 });
    const raw = refusal(Response_ResponseCode.RespFunctionNotAllowed, 'no card script');
    getLastSendOpts().onError(raw.responseCode, raw, CommandFailure.Timeout);
    expect(results).toEqual([{ status: 'refused', reason: 'no card script', failure: CommandFailure.Timeout }]);
  });

  it('fills the done defaults when the server sent no amount', () => {
    const results = tapAndCapture({ cardId: 3 });
    getLastSendOpts().onSuccess(create(Response_TapForManaSchema));
    expect(results).toEqual([{ status: 'done', amount: 0, restrictionNotTracked: false }]);
  });

  it('fills the needsChoice defaults when the server sent no amount', () => {
    const results = tapAndCapture({ cardId: 3 });
    // A plain object leaves the optional fields unset, unlike create() (which fills 0).
    getLastSendOpts().onSuccess({ needsChoice: true, options: ['W'] });
    expect(results).toEqual([{ status: 'needsChoice', abilityIndex: 0, options: ['W'], amount: 1 }]);
  });

  it('prefers the response granted ability key, then the request one', () => {
    const fromRequest = tapAndCapture({ cardId: 3, abilityIndex: 2, abilityKey: 'granted:request' });
    getLastSendOpts().onSuccess({ needsChoice: true, options: [] });
    expect(fromRequest[0]).toMatchObject({ abilityKey: 'granted:request', abilityIndex: 2 });

    const fromResponse = tapAndCapture({ cardId: 3, abilityKey: 'granted:request' });
    getLastSendOpts().onSuccess({ needsChoice: true, options: [], abilityKey: 'granted:response' });
    expect(fromResponse[0]).toMatchObject({ abilityKey: 'granted:response' });
  });

  it('falls back through the response, the request and 0 for a detailed option index', () => {
    const fromResponse = tapAndCapture({ cardId: 3, abilityIndex: 2 });
    getLastSendOpts().onSuccess({
      needsChoice: true,
      options: [],
      abilityIndex: 1,
      detailedOptions: [{ mana: 'G', abilityKey: 'granted:opt' }],
    });
    expect(fromResponse[0]).toMatchObject({
      detailedOptions: [expect.objectContaining({ abilityIndex: 1, mana: 'G', amount: 1, abilityKey: 'granted:opt' })],
    });

    const fromRequest = tapAndCapture({ cardId: 3, abilityIndex: 2 });
    getLastSendOpts().onSuccess({ needsChoice: true, options: [], detailedOptions: [{}] });
    expect(fromRequest[0]).toMatchObject({ detailedOptions: [expect.objectContaining({ abilityIndex: 2 })] });

    const fromZero = tapAndCapture({ cardId: 3 });
    getLastSendOpts().onSuccess({ needsChoice: true, options: [], detailedOptions: [{}] });
    expect(fromZero[0]).toMatchObject({
      detailedOptions: [expect.objectContaining({ abilityIndex: 0 })],
    });
  });

  it('maps C2 sacrificeCostParts (including selectorText) on detailedOptions when provided', () => {
    const results = tapAndCapture({ cardId: 7, abilityIndex: 1 });
    getLastSendOpts().onSuccess(create(Response_TapForManaSchema, {
      needsChoice: true,
      amount: 2,
      abilityIndex: 1,
      options: ['B'],
      sacrificeCandidates: [42],
      detailedOptions: [create(Response_TapForMana_OptionSchema, {
        abilityIndex: 1,
        mana: 'B',
        amount: 2,
        sacrificeCost: 'Creature',
        sacrificeCostParts: [{
          kind: ServerInfo_CostPart_Kind.SACRIFICE,
          amount: 1,
          selector: 'Creature',
          raw: 'Sac<1/Creature>',
          text: 'Sacrifice a creature',
          selectorText: 'a creature',
        }],
      })],
    }));
    expect(results[0]).toMatchObject({
      detailedOptions: [{
        sacrificeCost: 'Creature',
        sacrificeCostParts: [{
          kind: 'sacrifice',
          amount: 1,
          amountIsX: false,
          manaShards: [],
          selector: 'Creature',
          description: '',
          raw: 'Sac<1/Creature>',
          text: 'Sacrifice a creature',
          selectorText: 'a creature',
        }],
      }],
    });
  });

  it('omits selectorText when absent on sacrificeCostParts', () => {
    const results = tapAndCapture({ cardId: 7, abilityIndex: 1 });
    getLastSendOpts().onSuccess(create(Response_TapForManaSchema, {
      needsChoice: true,
      amount: 1,
      abilityIndex: 1,
      options: ['B'],
      detailedOptions: [create(Response_TapForMana_OptionSchema, {
        abilityIndex: 1,
        mana: 'B',
        amount: 1,
        sacrificeCost: 'Creature',
        sacrificeCostParts: [{
          kind: ServerInfo_CostPart_Kind.SACRIFICE,
          amount: 1,
          selector: 'Creature',
          raw: 'Sac<1/Creature>',
          text: 'Sacrifice a creature',
        }],
      })],
    }));
    expect(results[0].detailedOptions?.[0].sacrificeCostParts?.[0]).not.toHaveProperty('selectorText');
  });
});

describe('undoMana', () => {
  it('sends Command_UndoMana', () => {
    undoMana(gameId);
    expect(send).toHaveBeenCalledWith(gameId, Command_UndoMana_ext, expect.any(Object));
  });
});
