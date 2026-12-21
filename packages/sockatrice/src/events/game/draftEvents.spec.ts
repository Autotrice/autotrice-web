vi.mock('../../WebClient');

import { create } from '@bufbuild/protobuf';
import { Event_DraftStartedSchema, Event_DraftStateSchema } from '../../generated';
import { WebClient } from '../../WebClient';
import { draftStarted, draftState } from './draftEvents';

const meta = { gameId: 5, playerId: 2, context: null, secondsElapsed: 0, forcedByJudge: 0 };

describe('draft game events', () => {
  it('forwards the draft started payload with the game id', () => {
    const game = WebClient.instance.response.game as unknown as Record<string, ReturnType<typeof vi.fn>>;
    game.draftStarted = vi.fn();
    const data = create(Event_DraftStartedSchema, {
      setCode: 'DMU', packs: 3, seat: ['alice', 'bob'], packSize: 15, pickSeconds: 40,
    });
    draftStarted(data, meta);
    expect(game.draftStarted).toHaveBeenCalledWith(5, data);
  });

  it('forwards the draft state payload with the game id', () => {
    const game = WebClient.instance.response.game as unknown as Record<string, ReturnType<typeof vi.fn>>;
    game.draftState = vi.fn();
    const data = create(Event_DraftStateSchema, { packRound: 2, pickNumber: 4, waiting: true });
    draftState(data, meta);
    expect(game.draftState).toHaveBeenCalledWith(5, data);
  });

  it('keeps meta.gameId for every draft event', () => {
    const game = WebClient.instance.response.game as unknown as Record<string, ReturnType<typeof vi.fn>>;
    game.draftStarted = vi.fn();
    game.draftState = vi.fn();
    draftStarted(create(Event_DraftStartedSchema, {}), { ...meta, gameId: 9 });
    draftState(create(Event_DraftStateSchema, {}), { ...meta, gameId: 9 });
    expect(game.draftStarted).toHaveBeenCalledWith(9, expect.anything());
    expect(game.draftState).toHaveBeenCalledWith(9, expect.anything());
  });

  it('does nothing when the response has no draft handlers', () => {
    const game = WebClient.instance.response.game as unknown as Record<string, unknown>;
    const started = game.draftStarted;
    const state = game.draftState;
    game.draftStarted = undefined;
    game.draftState = undefined;
    try {
      expect(() => draftStarted(create(Event_DraftStartedSchema, {}), meta)).not.toThrow();
      expect(() => draftState(create(Event_DraftStateSchema, {}), meta)).not.toThrow();
    } finally {
      game.draftStarted = started;
      game.draftState = state;
    }
  });
});
