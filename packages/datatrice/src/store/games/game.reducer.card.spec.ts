import { create } from '@bufbuild/protobuf';
import { Event_RevealCardsSchema } from '@autotrice/sockatrice/generated';

import { makeCard, makeGameEntry, makePlayerEntry, makeState, makeZoneEntry } from '../../testing/fixtures/games';
import { Actions } from './game.actions';
import { gamesReducer } from './game.reducer';
import { MAX_WAITING_REVEALS } from './game.reducer.card';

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

/** `reveal` opens its own window too; these tests only want the faces it adds. */
function withoutReveal(state: ReturnType<typeof baseState>) {
  return { ...state, incomingReveal: null };
}

function deckOf(state: ReturnType<typeof baseState>) {
  return state.games[1].players[2].zones.deck;
}

describe('incomingRevealDismissed prunes the source hidden zone', () => {
  it('drops the revealed face from an opponent deck and clears the reveal', () => {
    let state = reveal(baseState());
    expect(deckOf(state).byId[REVEALED.id]).toBeDefined();

    state = gamesReducer(withoutReveal(state), show());
    state = gamesReducer(state, Actions.incomingRevealDismissed());

    expect(deckOf(state).byId[REVEALED.id]).toBeUndefined();
    expect(deckOf(state).order).not.toContain(REVEALED.id);
    expect(state.incomingReveal).toBeNull();
  });

  it('keeps the face when the source owner is the local player', () => {
    let state = reveal(baseState(2));
    state = gamesReducer(withoutReveal(state), show());
    state = gamesReducer(state, Actions.incomingRevealDismissed());

    expect(deckOf(state).byId[REVEALED.id]).toBeDefined();
    expect(deckOf(state).order).toContain(REVEALED.id);
    expect(state.incomingReveal).toBeNull();
  });

  it('keeps a card the dismissed reveal did not name', () => {
    let state = reveal(baseState(), [REVEALED, OTHER]);
    state = gamesReducer(withoutReveal(state), show([REVEALED]));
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
    state = gamesReducer(withoutReveal(state), show());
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
    state = gamesReducer(withoutReveal(state), show());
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
    state = gamesReducer(withoutReveal(state), show());
    state = gamesReducer(state, Actions.incomingRevealDismissed());

    expect(deckOf(state).byId[REVEALED.id]).toBeUndefined();
    expect(deckOf(state).byId[OTHER.id]).toBeDefined();
    expect(deckOf(state).order).toEqual([OTHER.id]);
    expect(state.incomingReveal).toBeNull();
  });

  it('is a no-op when the game or zone is gone', () => {
    let state = reveal(baseState());
    state = gamesReducer(withoutReveal(state), show());

    const withoutGame = gamesReducer({ ...state, games: {} }, Actions.incomingRevealDismissed());
    expect(withoutGame.incomingReveal).toBeNull();

    state = reveal(baseState());
    state = gamesReducer(withoutReveal(state), show());
    const withoutZone = gamesReducer(
      { ...state, games: { 1: { ...state.games[1], players: { 1: state.games[1].players[1] } } } },
      Actions.incomingRevealDismissed(),
    );
    expect(withoutZone.incomingReveal).toBeNull();
  });
});

describe('reveals that arrive while one is open', () => {
  const state = baseState();

  function names(from: ReturnType<typeof baseState>) {
    return [from.incomingReveal, ...(from.waitingReveals ?? [])].map((shown) => shown?.cards.map((card) => card.name).join());
  }

  function lend(from: ReturnType<typeof baseState>, cards: (typeof REVEALED)[]) {
    return gamesReducer(from, Actions.cardsRevealed({
      gameId: 1, playerId: 2, data: create(Event_RevealCardsSchema, { zoneName: 'deck', cards, grantWriteAccess: true }),
    }));
  }

  it('wait in order, and closing one brings up the next', () => {
    let next = reveal(reveal(reveal(state, [REVEALED]), [OTHER]), [REVEALED]);
    expect(names(next)).toEqual(['Island', 'Forest', 'Island']);

    next = gamesReducer(next, Actions.incomingRevealDismissed());
    expect(names(next)).toEqual(['Forest', 'Island']);
    next = gamesReducer(next, Actions.incomingRevealDismissed());
    next = gamesReducer(next, Actions.incomingRevealDismissed());
    expect(next.incomingReveal).toBeNull();
    expect(next.waitingReveals).toBeUndefined();
  });

  it('closing all leaves none, and drops the faces of every one', () => {
    const next = gamesReducer(reveal(reveal(state), [OTHER]), Actions.incomingRevealDismissed({ all: true }));
    expect(next.incomingReveal).toBeNull();
    expect(next.waitingReveals).toBeUndefined();
    expect(deckOf(next).order).toEqual([]);
  });

  it('lending a zone again updates its own entry in place', () => {
    const next = lend(reveal(lend(state, [REVEALED]), [OTHER]), [REVEALED, OTHER]);
    expect(names(next)).toEqual(['Island,Forest', 'Forest']);
  });

  it('a read-only reveal leaves the live view of a lent zone alone', () => {
    const next = reveal(lend(state, [REVEALED, OTHER]), [OTHER]);
    expect(deckOf(next).revealedCards?.map((card) => card.name)).toEqual(['Island', 'Forest']);
  });

  it('keeps a limited number, dropping the oldest that waits but never the open one or a lent zone', () => {
    let next = lend(reveal(state), [OTHER]);
    const many = Array.from({ length: MAX_WAITING_REVEALS + 2 }, (_, i) => makeCard({ id: 2000 + i, name: `Card ${i}` }));
    for (const card of many) {
      next = reveal(next, [card]);
    }
    expect(names(next)).toEqual(['Island', 'Forest', ...many.slice(2).map((card) => card.name)]);
    expect(deckOf(next).byId[many[0].id]).toBeUndefined();
    expect(deckOf(next).byId[many[2].id]).toBeDefined();
  });
});
