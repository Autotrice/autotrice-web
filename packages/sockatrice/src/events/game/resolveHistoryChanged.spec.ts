vi.mock('../../WebClient');

import { create } from '@bufbuild/protobuf';
import { WebClient } from '../../WebClient';
import { Event_ResolveHistoryChangedSchema } from '../../generated';
import { resolveHistoryChanged } from './resolveHistoryChanged';

const meta = { gameId: 5, playerId: 2, context: null, secondsElapsed: 0, forcedByJudge: 0 };

describe('resolveHistoryChanged event', () => {
  const game = () => WebClient.instance.response.game as unknown as Record<string, ReturnType<typeof vi.fn>>;

  beforeEach(() => {
    game().resolveHistoryChanged = vi.fn();
  });

  it('forwards the game id and the entries oldest first', () => {
    const data = create(Event_ResolveHistoryChangedSchema, {
      entries: [{ id: 1, label: 'Bolt', controllerPlayerId: 2, turn: 3, phase: 4 }, { id: 2, label: 'Opt' }],
    });
    resolveHistoryChanged(data, meta);
    expect(game().resolveHistoryChanged).toHaveBeenCalledWith(5, data.entries);
  });

  it('forwards an empty list', () => {
    resolveHistoryChanged(create(Event_ResolveHistoryChangedSchema, {}), meta);
    expect(game().resolveHistoryChanged).toHaveBeenCalledWith(5, []);
  });
});
