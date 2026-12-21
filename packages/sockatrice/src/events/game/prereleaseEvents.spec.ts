vi.mock('../../WebClient');

import { create } from '@bufbuild/protobuf';
import { WebClient } from '../../WebClient';
import {
  Event_DrawOfferSchema,
  Event_MatchScoreSchema,
  Event_PrereleasePairingsSchema,
  Event_PrereleaseStandingsSchema,
  Event_PrereleaseTradingWindowSchema,
} from '../../generated';
import { drawOffer, matchScore, prereleasePairings, prereleaseStandings, prereleaseTradingWindow } from './prereleaseEvents';

const meta = { gameId: 5, playerId: -1, context: undefined } as never;

describe('prerelease game events', () => {
  it('route each event to the game response by game id', () => {
    const game = WebClient.instance.response.game as unknown as Record<string, ReturnType<typeof vi.fn>>;
    game.prereleasePairings = vi.fn();
    game.prereleaseStandings = vi.fn();
    game.drawOffer = vi.fn();
    game.matchScore = vi.fn();
    const pairings = create(Event_PrereleasePairingsSchema, { round: 1, maxRounds: 3 });
    const standings = create(Event_PrereleaseStandingsSchema, { round: 1 });
    const score = create(Event_MatchScoreSchema, { gamesPlayed: 1 });
    prereleasePairings(pairings, meta);
    prereleaseStandings(standings, meta);
    drawOffer(create(Event_DrawOfferSchema, { playerId: 2 }), meta);
    drawOffer(create(Event_DrawOfferSchema), meta);
    matchScore(score, meta);
    expect(game.prereleasePairings).toHaveBeenCalledWith(5, pairings);
    expect(game.prereleaseStandings).toHaveBeenCalledWith(5, standings);
    expect(game.drawOffer.mock.calls).toEqual([[5, 2], [5, -1]]);
    expect(game.matchScore).toHaveBeenCalledWith(5, score);
  });

  it.each([true, false])('forwards the trading window open=%s flag', (open) => {
    const game = WebClient.instance.response.game as unknown as Record<string, ReturnType<typeof vi.fn>>;
    game.prereleaseTradingWindow = vi.fn();
    prereleaseTradingWindow(create(Event_PrereleaseTradingWindowSchema, { open }), meta);
    expect(game.prereleaseTradingWindow).toHaveBeenCalledWith(5, open);
  });
});
