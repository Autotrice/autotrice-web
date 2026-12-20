import { create } from '@bufbuild/protobuf';
import {
  Event_MatchScoreSchema,
  Event_PrereleasePairingsSchema,
  Event_PrereleaseStandingsSchema,
} from '@autotrice/sockatrice/generated';

import { makeGameEntry, makeState } from '../../testing/fixtures/games';
import { Actions } from './game.actions';
import { gamesReducer } from './game.reducer';

const stateWith = () => makeState({ games: { 1: makeGameEntry() } });

describe('prerelease reducers', () => {
  it('keeps the latest pairings and standings snapshots', () => {
    let state = gamesReducer(stateWith(), Actions.prereleasePairings({
      gameId: 1,
      pairings: create(Event_PrereleasePairingsSchema, {
        round: 1, maxRounds: 3, tables: [{ table: 1, playerA: 'a', playerB: 'b', gameId: 7 }],
      }),
    }));
    state = gamesReducer(state, Actions.prereleasePairings({
      gameId: 1, pairings: create(Event_PrereleasePairingsSchema, { round: 2, maxRounds: 3 }),
    }));
    state = gamesReducer(state, Actions.prereleaseStandings({
      gameId: 1, standings: create(Event_PrereleaseStandingsSchema, { round: 1, standings: [{ rank: 1, name: 'a', matchPoints: 3 }] }),
    }));
    expect(state.games[1].prereleasePairings?.round).toBe(2);
    expect(state.games[1].prereleaseStandings?.standings[0].name).toBe('a');
  });

  it('tracks a draw offer until it is withdrawn or a score arrives', () => {
    let state = gamesReducer(stateWith(), Actions.drawOffer({ gameId: 1, playerId: 2 }));
    expect(state.games[1].drawOfferedBy).toBe(2);
    state = gamesReducer(state, Actions.drawOffer({ gameId: 1, playerId: -1 }));
    expect(state.games[1].drawOfferedBy).toBeUndefined();
    state = gamesReducer(state, Actions.drawOffer({ gameId: 1, playerId: 2 }));
    state = gamesReducer(state, Actions.matchScore({
      gameId: 1, score: create(Event_MatchScoreSchema, { gamesPlayed: 1, players: [{ playerName: 'a', wins: 1 }] }),
    }));
    expect(state.games[1].drawOfferedBy).toBeUndefined();
    expect(state.games[1].matchScore?.gamesPlayed).toBe(1);
  });

  it('keeps deck problems until a deck is accepted', () => {
    let state = gamesReducer(stateWith(), Actions.deckRejected({ gameId: 1, problems: ['Only 30 main-deck cards.'] }));
    expect(state.games[1].deckRejection).toEqual(['Only 30 main-deck cards.']);
    state = gamesReducer(state, Actions.deckSelected({ gameId: 1, deckList: '<cockatrice_deck/>' }));
    expect(state.games[1].deckRejection).toBeUndefined();
  });

  it('ignores unknown games', () => {
    const state = stateWith();
    expect(gamesReducer(state, Actions.drawOffer({ gameId: 9, playerId: 1 }))).toBe(state);
  });
});
