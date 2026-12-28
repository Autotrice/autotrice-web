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

const meta = { gameId: 5, playerId: -1, context: undefined, secondsElapsed: 0, forcedByJudge: 0 };

type PrereleaseHandler =
  | 'prereleasePairings' | 'prereleaseStandings' | 'prereleaseTradingWindow' | 'drawOffer' | 'matchScore';

const handlers: PrereleaseHandler[] = [
  'prereleasePairings', 'prereleaseStandings', 'prereleaseTradingWindow', 'drawOffer', 'matchScore',
];

// The shared WebClient mock does not declare the optional prerelease handlers,
// so each test installs them and asserts through WebClient.instance.response.
const gameHandler = (name: PrereleaseHandler) =>
  (WebClient.instance.response.game as unknown as Record<string, ReturnType<typeof vi.fn>>)[name];

describe('prerelease game events', () => {
  beforeEach(() => {
    const game = WebClient.instance.response.game as unknown as Record<string, ReturnType<typeof vi.fn>>;
    for (const name of handlers) {
      game[name] = vi.fn();
    }
  });

  it('routes each event to the game response by game id', () => {
    const pairings = create(Event_PrereleasePairingsSchema, { round: 1, maxRounds: 3 });
    const standings = create(Event_PrereleaseStandingsSchema, { round: 1 });
    const score = create(Event_MatchScoreSchema, { gamesPlayed: 1 });
    prereleasePairings(pairings, meta);
    prereleaseStandings(standings, meta);
    drawOffer(create(Event_DrawOfferSchema, { playerId: 2 }), meta);
    drawOffer(create(Event_DrawOfferSchema), meta);
    matchScore(score, meta);
    expect(gameHandler('prereleasePairings')).toHaveBeenCalledWith(5, pairings);
    expect(gameHandler('prereleaseStandings')).toHaveBeenCalledWith(5, standings);
    expect(gameHandler('drawOffer').mock.calls).toEqual([[5, 2], [5, -1]]);
    expect(gameHandler('matchScore')).toHaveBeenCalledWith(5, score);
  });

  it.each([true, false])('forwards the trading window open=%s flag', (open) => {
    prereleaseTradingWindow(create(Event_PrereleaseTradingWindowSchema, { open }), meta);
    expect(gameHandler('prereleaseTradingWindow')).toHaveBeenCalledWith(5, open);
  });

  it('tolerates empty prerelease payloads and keeps meta.gameId', () => {
    const judgeMeta = { ...meta, gameId: 9 };
    expect(() => prereleasePairings(create(Event_PrereleasePairingsSchema, {}), judgeMeta)).not.toThrow();
    expect(() => prereleaseStandings(create(Event_PrereleaseStandingsSchema, {}), judgeMeta)).not.toThrow();
    expect(() => prereleaseTradingWindow(create(Event_PrereleaseTradingWindowSchema, {}), judgeMeta)).not.toThrow();
    expect(() => drawOffer(create(Event_DrawOfferSchema, {}), judgeMeta)).not.toThrow();
    expect(() => matchScore(create(Event_MatchScoreSchema, {}), judgeMeta)).not.toThrow();
    expect(gameHandler('prereleasePairings')).toHaveBeenCalledWith(9, expect.anything());
    expect(gameHandler('prereleaseStandings')).toHaveBeenCalledWith(9, expect.anything());
    expect(gameHandler('prereleaseTradingWindow')).toHaveBeenCalledWith(9, false);
    expect(gameHandler('drawOffer')).toHaveBeenCalledWith(9, -1);
    expect(gameHandler('matchScore')).toHaveBeenCalledWith(9, expect.anything());
  });

  it('does nothing when the response has no prerelease handlers', () => {
    const game = WebClient.instance.response.game as unknown as Record<string, unknown>;
    const saved = handlers.map((name) => game[name]);
    for (const name of handlers) {
      game[name] = undefined;
    }
    try {
      expect(() => prereleasePairings(create(Event_PrereleasePairingsSchema, {}), meta)).not.toThrow();
      expect(() => prereleaseStandings(create(Event_PrereleaseStandingsSchema, {}), meta)).not.toThrow();
      expect(() => prereleaseTradingWindow(create(Event_PrereleaseTradingWindowSchema, {}), meta)).not.toThrow();
      expect(() => drawOffer(create(Event_DrawOfferSchema, {}), meta)).not.toThrow();
      expect(() => matchScore(create(Event_MatchScoreSchema, {}), meta)).not.toThrow();
    } finally {
      handlers.forEach((name, index) => {
        game[name] = saved[index];
      });
    }
  });
});
