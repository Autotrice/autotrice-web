vi.mock('../../WebClient');

import type { Mock } from 'vitest';
import { WebClient } from '../../WebClient';
import { Command_ActivateAbility_ext, Response_ResponseCode } from '../../generated';
import { makeCallbackHelpers } from '../../testing/callback-helpers';
import { activateAbility, type ActivateAbilityResult } from './activateAbility';

const send = WebClient.instance.protobuf.sendGameCommand as Mock;
const { getLastSendOpts } = makeCallbackHelpers(send, 3);
const gameId = 4;

function activateAndCapture(params: Parameters<typeof activateAbility>[1]) {
  const results: ActivateAbilityResult[] = [];
  activateAbility(gameId, params, (r) => results.push(r));
  return results;
}

describe('activateAbility', () => {
  beforeEach(() => {
    send.mockClear();
  });

  it('sends Command_ActivateAbility with the card and ability index', () => {
    activateAbility(gameId, { cardId: 12, abilityIndex: 2 }, () => {});
    expect(send).toHaveBeenCalledWith(
      gameId,
      Command_ActivateAbility_ext,
      expect.objectContaining({ cardId: 12, abilityIndex: 2 }),
      expect.anything(),
    );
    expect(send.mock.calls[0][2].payCost).toBeFalsy();
  });

  it('passes payCost through when asked', () => {
    activateAbility(gameId, { cardId: 12, abilityIndex: 0, payCost: true }, () => {});
    expect(send.mock.calls[0][2].payCost).toBe(true);
  });

  it('passes x through when the cost has X', () => {
    activateAbility(gameId, { cardId: 12, abilityIndex: 0, payCost: true, x: 3 }, () => {});
    expect(send.mock.calls[0][2].x).toBe(3);
  });

  it('leaves x unset when no X was chosen', () => {
    activateAbility(gameId, { cardId: 12, abilityIndex: 0, payCost: true }, () => {});
    expect(Object.prototype.hasOwnProperty.call(send.mock.calls[0][2], 'x')).toBe(false);
  });

  it('sends zone hand and cycle for a cycling request', () => {
    activateAbility(gameId, { cardId: 8, abilityIndex: 0, cycle: true, payCost: true }, () => {});
    expect(send.mock.calls[0][2]).toEqual(expect.objectContaining({ cardId: 8, zone: 'hand', cycle: true, payCost: true }));
  });

  it('sends zone when activating an ability from hand or another non-table zone', () => {
    activateAbility(gameId, { cardId: 9, abilityIndex: 1, zone: 'hand', payCost: true }, () => {});
    expect(send.mock.calls[0][2]).toEqual(expect.objectContaining({ cardId: 9, abilityIndex: 1, zone: 'hand', payCost: true }));
    expect(send.mock.calls[0][2].cycle).toBeFalsy();
  });

  it('passes abilityKey and playerId through when set', () => {
    activateAbility(gameId, { cardId: 12, abilityIndex: 3, abilityKey: 'G:1:2:AB', playerId: 7 }, () => {});
    expect(send.mock.calls[0][2]).toEqual(
      expect.objectContaining({ cardId: 12, abilityIndex: 3, abilityKey: 'G:1:2:AB', playerId: 7 }),
    );
  });

  it('forces zone grave for an unearth request', () => {
    activateAbility(gameId, { cardId: 12, abilityIndex: 0, zone: 'exile', unearth: true, payCost: true }, () => {});
    expect(send.mock.calls[0][2]).toEqual(
      expect.objectContaining({ cardId: 12, zone: 'grave', unearth: true, payCost: true }),
    );
  });

  it('leaves abilityKey, playerId and unearth unset when not asked', () => {
    activateAbility(gameId, { cardId: 12, abilityIndex: 0 }, () => {});
    const command = send.mock.calls[0][2];
    expect(Object.prototype.hasOwnProperty.call(command, 'abilityKey')).toBe(false);
    expect(command.playerId ?? -1).toBe(-1);
    expect(command.unearth).toBeFalsy();
  });

  it('sends ignoreEffect with the permanent and its controller, and leaves it unset otherwise', () => {
    activateAbility(gameId, { cardId: 15, abilityIndex: 0, playerId: 7, ignoreEffect: true }, () => {});
    expect(send.mock.calls[0][2]).toEqual(expect.objectContaining({ cardId: 15, playerId: 7, ignoreEffect: true }));
    activateAbility(gameId, { cardId: 15, abilityIndex: 0 }, () => {});
    expect(send.mock.calls[1][2].ignoreEffect).toBeFalsy();
  });

  it('sends castPrepared without changing zone away from table', () => {
    activateAbility(gameId, { cardId: 15, abilityIndex: 0, castPrepared: true, payCost: true }, () => {});
    expect(send.mock.calls[0][2]).toEqual(
      expect.objectContaining({ cardId: 15, abilityIndex: 0, castPrepared: true, payCost: true }),
    );
    expect(send.mock.calls[0][2].zone).toBe('table');
    expect(send.mock.calls[0][2].cycle).toBeFalsy();
  });

  it('reports activated on success', () => {
    const results = activateAndCapture({ cardId: 1, abilityIndex: 0 });
    getLastSendOpts().onSuccess({});
    expect(results).toEqual([{ status: 'activated' }]);
  });

  it('reports unsupported when the server lacks the command or automation', () => {
    const results = activateAndCapture({ cardId: 1, abilityIndex: 0 });
    getLastSendOpts().onError(Response_ResponseCode.RespFunctionNotAllowed, {});
    expect(results).toEqual([{ status: 'unsupported' }]);
  });

  it('reports refused when the server says no', () => {
    const results = activateAndCapture({ cardId: 1, abilityIndex: 0 });
    getLastSendOpts().onError(Response_ResponseCode.RespContextError, {});
    expect(results).toEqual([{ status: 'refused' }]);
  });
});
