vi.mock('../../WebClient');

import type { Mock } from 'vitest';
import { WebClient } from '../../WebClient';
import { Command_SetPlayerOrder_ext, Command_SetPlayerOrderSchema } from '../../generated';
import { setPlayerOrder } from './setPlayerOrder';

const send = WebClient.instance.protobuf.sendGameCommand as Mock;

describe('setPlayerOrder', () => {
  it('sends Command_SetPlayerOrder with the player names and the options', () => {
    const options = { onError: vi.fn() };
    setPlayerOrder(4, { playerNames: ['Bob', 'Alice'] }, options);
    expect(send).toHaveBeenCalledWith(4, Command_SetPlayerOrder_ext, expect.any(Object), options);
    const message = send.mock.calls.at(-1)![2];
    expect(message.$typeName).toBe(Command_SetPlayerOrderSchema.typeName);
    expect(message.playerNames).toEqual(['Bob', 'Alice']);
    expect(message.randomize).toBe(false);
  });

  it('sends randomize without a name list for a shuffle', () => {
    setPlayerOrder(4, { randomize: true });
    const message = send.mock.calls.at(-1)![2];
    expect(message.randomize).toBe(true);
    expect(message.playerNames).toEqual([]);
  });
});
