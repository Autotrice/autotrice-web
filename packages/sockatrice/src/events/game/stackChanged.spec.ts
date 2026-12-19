vi.mock('../../WebClient');

import { create } from '@bufbuild/protobuf';
import { WebClient } from '../../WebClient';
import { Event_StackChangedSchema } from '../../generated';
import { stackChanged } from './stackChanged';

const meta = { gameId: 5, playerId: 2, context: null, secondsElapsed: 0, forcedByJudge: 0 };

describe('stackChanged event', () => {
  const game = () => WebClient.instance.response.game as unknown as Record<string, ReturnType<typeof vi.fn>>;

  beforeEach(() => {
    game().stackChanged = vi.fn();
  });

  it('forwards the game id and the entries in server order', () => {
    const data = create(Event_StackChangedSchema, {
      stackOrder: [{ playerId: 1, cardId: 10 }, { playerId: 2, cardId: 20 }],
    });
    stackChanged(data, meta);
    expect(game().stackChanged).toHaveBeenCalledWith(5, data.stackOrder);
  });

  it('forwards an empty list', () => {
    const data = create(Event_StackChangedSchema, {});
    stackChanged(data, meta);
    expect(game().stackChanged).toHaveBeenCalledWith(5, []);
  });
});
