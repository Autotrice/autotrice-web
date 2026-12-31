import { create } from '@bufbuild/protobuf';
import { Event_RevealCardsSchema } from '@autotrice/sockatrice/generated';

import { makeCard, makeGameEntry, makePlayerEntry, makeState, makeZoneEntry } from '../../testing/fixtures/games';
import { Actions } from './game.actions';
import { gamesReducer } from './game.reducer';

const REVEALED = makeCard({ id: 1201, name: 'Island' });
const OTHER = makeCard({ id: 1202, name: 'Forest' });

function baseState(localPlayerId = 1, deck = makeZoneEntry({ name: 'deck', cardCount: 30 })) {
  return makeState({
    games: {
      1: makeGameEntry({
        localPlayerId,
        players: {
          1: makePlayerEntry(),
          2: makePlayerEntry({ zones: { deck } }),
        },
      }),
    },
  });
}

function reveal(state: ReturnType<typeof baseState>, cards = [REVEALED]) {
  return gamesReducer(state, Actions.cardsRevealed({
    gameId: 1,
    playerId: 2,
    data: create(Event_RevealCardsSchema, { zoneName: 'deck', cards }),
  }));
}

function show(cards = [REVEALED], sourceOwnerId = 2) {
  return Actions.incomingRevealShown({
    gameId: 1, sourceOwnerId, zoneName: 'deck', cards, grantWriteAccess: false,
  });
}

function deckOf(state: ReturnType<typeof baseState>) {
  return state.games[1].players[2].zones.deck;
}

describe('incomingRevealDismissed prunes the source hidden zone', () => {
  it('drops the revealed face from an opponent deck and clears the reveal', () => {
    let state = reveal(baseState());
    expect(deckOf(state).byId[REVEALED.id]).toBeDefined();

    state = gamesReducer(state, show());
    state = gamesReducer(state, Actions.incomingRevealDismissed());

    expect(deckOf(state).byId[REVEALED.id]).toBeUndefined();
    expect(deckOf(state).order).not.toContain(REVEALED.id);
    expect(state.incomingReveal).toBeNull();
  });

  it('keeps the face when the source owner is the local player', () => {
    let state = reveal(baseState(2));
    state = gamesReducer(state, show());
    state = gamesReducer(state, Actions.incomingRevealDismissed());

    expect(deckOf(state).byId[REVEALED.id]).toBeDefined();
    expect(deckOf(state).order).toContain(REVEALED.id);
    expect(state.incomingReveal).toBeNull();
  });

  it('keeps a card the dismissed reveal did not name', () => {
    let state = reveal(baseState(), [REVEALED, OTHER]);
    state = gamesReducer(state, show([REVEALED]));
    state = gamesReducer(state, Actions.incomingRevealDismissed());

    expect(deckOf(state).byId[REVEALED.id]).toBeUndefined();
    expect(deckOf(state).byId[OTHER.id]).toBeDefined();
    expect(deckOf(state).order).toEqual([OTHER.id]);
  });

  it('keeps an id still referenced by the open zone view', () => {
    let state = reveal(baseState());
    // The reveal seeds the view with positional ids, so open a view that still shows the card.
    const players = state.games[1].players;
    const deck = { ...deckOf(state), revealedCards: [makeCard({ id: REVEALED.id, name: 'Island' })] };
    state = {
      ...state,
      games: {
        ...state.games,
        1: { ...state.games[1], players: { ...players, 2: { ...players[2], zones: { ...players[2].zones, deck } } } },
      },
    };
    state = gamesReducer(state, show());
    state = gamesReducer(state, Actions.incomingRevealDismissed());

    expect(deckOf(state).byId[REVEALED.id]).toBeDefined();
  });

  it('keeps an id equal to the persistent top reveal', () => {
    const deck = makeZoneEntry({
      name: 'deck',
      cardCount: 30,
      topRevealedCard: makeCard({ id: REVEALED.id, name: 'Island' }),
    });
    let state = reveal(baseState(1, deck));
    state = gamesReducer(state, show());
    state = gamesReducer(state, Actions.incomingRevealDismissed());

    expect(deckOf(state).byId[REVEALED.id]).toBeDefined();
  });

  it('is a no-op when the card already left the zone', () => {
    const deck = makeZoneEntry({
      name: 'deck',
      cardCount: 29,
      order: [OTHER.id],
      byId: { [OTHER.id]: OTHER },
    });
    let state = baseState(1, deck);
    state = gamesReducer(state, show());
    state = gamesReducer(state, Actions.incomingRevealDismissed());

    expect(deckOf(state).byId[REVEALED.id]).toBeUndefined();
    expect(deckOf(state).byId[OTHER.id]).toBeDefined();
    expect(deckOf(state).order).toEqual([OTHER.id]);
    expect(state.incomingReveal).toBeNull();
  });

  it('is a no-op when the game or zone is gone', () => {
    let state = reveal(baseState());
    state = gamesReducer(state, show());

    const withoutGame = gamesReducer({ ...state, games: {} }, Actions.incomingRevealDismissed());
    expect(withoutGame.incomingReveal).toBeNull();

    state = reveal(baseState());
    state = gamesReducer(state, show());
    const withoutZone = gamesReducer(
      { ...state, games: { 1: { ...state.games[1], players: { 1: state.games[1].players[1] } } } },
      Actions.incomingRevealDismissed(),
    );
    expect(withoutZone.incomingReveal).toBeNull();
  });
});
