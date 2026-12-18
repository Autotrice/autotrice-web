vi.mock('../../WebClient');

import { create } from '@bufbuild/protobuf';
import { WebClient } from '../../WebClient';
import { Event_PlayerOrderChangedSchema } from '../../generated';
import { playerOrderChanged } from './playerOrderChanged';

const meta = { gameId: 5, playerId: 2, context: null, secondsElapsed: 0, forcedByJudge: 0 };

describe('playerOrderChanged event', () => {
  it('delegates to WebClient.instance.response.game.playerOrderChanged with the names and flag', () => {
    const game = WebClient.instance.response.game as unknown as Record<string, ReturnType<typeof vi.fn>>;
    game.playerOrderChanged = vi.fn();
    const data = create(Event_PlayerOrderChangedSchema, { playerNames: ['Bob', 'Alice'], randomized: true });
    playerOrderChanged(data, meta);
    expect(game.playerOrderChanged).toHaveBeenCalledWith(5, ['Bob', 'Alice'], true);
  });
});
