vi.mock('../../WebClient');

import { create } from '@bufbuild/protobuf';
import { WebClient } from '../../WebClient';
import { Event_PlayerOrderChangedSchema } from '../../generated';
import { playerOrderChanged } from './playerOrderChanged';

const meta = { gameId: 5, playerId: 2, context: null, secondsElapsed: 0, forcedByJudge: 0 };

describe('playerOrderChanged event', () => {
  it('delegates to WebClient.instance.response.game.playerOrderChanged with the names, flag, and ids', () => {
    const game = WebClient.instance.response.game as unknown as Record<string, ReturnType<typeof vi.fn>>;
    game.playerOrderChanged = vi.fn();
    const data = create(Event_PlayerOrderChangedSchema, {
      playerNames: ['Bob', 'Alice'],
      randomized: true,
      playerIds: [2, 1],
    });
    playerOrderChanged(data, meta);
    expect(game.playerOrderChanged).toHaveBeenCalledWith(5, ['Bob', 'Alice'], true, [2, 1]);
  });

  it('passes undefined playerIds when the server omitted them', () => {
    const game = WebClient.instance.response.game as unknown as Record<string, ReturnType<typeof vi.fn>>;
    game.playerOrderChanged = vi.fn();
    const data = create(Event_PlayerOrderChangedSchema, { playerNames: ['Bob', 'Alice'], randomized: false });
    playerOrderChanged(data, meta);
    expect(game.playerOrderChanged).toHaveBeenCalledWith(5, ['Bob', 'Alice'], false, undefined);
  });
});
