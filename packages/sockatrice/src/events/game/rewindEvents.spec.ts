vi.mock('../../WebClient');

import { create } from '@bufbuild/protobuf';
import {
  Event_RewindApprovalAsked_ext,
  Event_RewindRequested_ext,
  Event_RewindResolved_ext,
  Event_RewindApprovalAskedSchema,
  Event_RewindRequestedSchema,
  Event_RewindResolvedSchema,
  Event_RewindResolved_Outcome,
} from '../../generated';
import { WebClient } from '../../WebClient';
import { GameEvents } from './index';
import { rewindApprovalAsked, rewindRequested, rewindResolved } from './rewindEvents';

const meta = { gameId: 5, playerId: 2, context: null, secondsElapsed: 0, forcedByJudge: 0 };

describe('rewind events', () => {
  it('forwards Event_RewindRequested with the game id', () => {
    const data = create(Event_RewindRequestedSchema, { requestId: 1, approverPlayerIds: [2], timeoutSeconds: 60 });
    rewindRequested(data, meta);
    expect(WebClient.instance.response.game.rewindRequested).toHaveBeenCalledWith(5, data);
  });

  it('forwards Event_RewindApprovalAsked with the game id', () => {
    const data = create(Event_RewindApprovalAskedSchema, { requestId: 1, actionCount: 3 });
    rewindApprovalAsked(data, meta);
    expect(WebClient.instance.response.game.rewindApprovalAsked).toHaveBeenCalledWith(5, data);
  });

  it('forwards Event_RewindResolved with the game id', () => {
    const data = create(Event_RewindResolvedSchema, { requestId: 1, outcome: Event_RewindResolved_Outcome.TIMED_OUT });
    rewindResolved(data, meta);
    expect(WebClient.instance.response.game.rewindResolved).toHaveBeenCalledWith(5, data);
  });

  it('registers all three in the game event registry', () => {
    const registered = GameEvents.map(([ext]) => ext);
    expect(registered).toEqual(
      expect.arrayContaining([Event_RewindRequested_ext, Event_RewindApprovalAsked_ext, Event_RewindResolved_ext]),
    );
  });
});
