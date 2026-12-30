import { create } from '@bufbuild/protobuf';
import { games } from '@autotrice/data';
import { Event_MoveCardSchema } from '@autotrice/sockatrice/generated';

import {
  cancelFlightFrom,
  captureFlight,
  cardFlightMiddleware,
  noteCardDrop,
  queueOwnFlight,
  setFlightGame,
  takeCancelled,
  takeFlightRequests,
  type FlightMove,
} from './cardFlightStore';
import { flightPileProps } from './flightTargets';
import { placeCard, placeElement } from './flightTestUtils';

const handToGrave: FlightMove = {
  startPlayerId: 1, startZone: 'hand', cardId: 7, targetPlayerId: 1, targetZone: 'grave',
  newCardId: 12, name: 'Ogre', providerId: 'abc', faceDown: false,
};

function serverMove(move: Partial<FlightMove> = {}) {
  const { startPlayerId, startZone, cardId, targetPlayerId, targetZone, newCardId, name } = { ...handToGrave, ...move };
  return games.Actions.cardMoved({
    gameId: 1,
    playerId: startPlayerId,
    data: create(Event_MoveCardSchema, { startPlayerId, startZone, cardId, targetPlayerId, targetZone, newCardId, cardName: name }),
  });
}

function runMiddleware(action: unknown) {
  const next = vi.fn();
  cardFlightMiddleware({ dispatch: vi.fn(), getState: vi.fn() })(next)(action);
  expect(next).toHaveBeenCalledWith(action);
}

beforeEach(() => {
  setFlightGame(1);
  takeFlightRequests();
});

afterEach(() => {
  setFlightGame(null);
  document.body.innerHTML = '';
  vi.useRealTimers();
});

describe('captureFlight', () => {
  it('measures the card before it moves, and aims at its new id', () => {
    placeCard('7', 'hand', '1', { left: 10, top: 20, width: 60, height: 84 });
    const request = captureFlight(handToGrave);
    expect(request).toMatchObject({ fromCard: true, name: 'Ogre', toPlayerId: 1, toZone: 'grave', toCardId: 12 });
    expect(request?.from).toMatchObject({ left: 10, top: 20, width: 60 });
  });

  it('starts from the pile when the card has no element of its own', () => {
    placeElement(flightPileProps(1, 'deck') as Record<string, string>, { left: 0, top: 0, width: 50, height: 70 });
    const request = captureFlight({ ...handToGrave, startZone: 'deck', cardId: -1, newCardId: -1 });
    expect(request).toMatchObject({ fromCard: false, toCardId: -1 });
  });

  it('does not fly a move within one zone, or one with nothing on screen', () => {
    placeCard('7', 'hand', '1', { left: 0, top: 0, width: 60, height: 84 });
    expect(captureFlight({ ...handToGrave, targetZone: 'hand' })).toBeNull();
    expect(captureFlight({ ...handToGrave, startZone: 'rfg' })).toBeNull();
  });
});

describe('cardFlightMiddleware', () => {
  beforeEach(() => {
    placeCard('7', 'hand', '1', { left: 0, top: 0, width: 60, height: 84 });
  });

  it('queues a flight for a server move in the shown game', () => {
    runMiddleware(serverMove());
    expect(takeFlightRequests()).toHaveLength(1);
  });

  it('ignores other games, and every game once flights are off', () => {
    runMiddleware({ ...serverMove(), payload: { ...serverMove().payload, gameId: 2 } });
    setFlightGame(null);
    runMiddleware(serverMove());
    expect(takeFlightRequests()).toHaveLength(0);
  });

  it('skips the server confirming a move this client already applied', () => {
    const key = games.moveOpKey(1, 1, 7);
    games.beginOptimistic(key, () => undefined);
    runMiddleware(serverMove());
    games.consumeOptimistic(key);
    expect(takeFlightRequests()).toHaveLength(0);
  });

  it('flies a server move whose (player, card) only matches a pending move in another game', () => {
    const key = games.moveOpKey(2, 1, 7);
    games.beginOptimistic(key, () => undefined);
    runMiddleware(serverMove());
    games.consumeOptimistic(key);
    expect(takeFlightRequests()).toHaveLength(1);
  });
});

describe('cancelFlightFrom', () => {
  it('calls off one flight from that card, once', () => {
    placeCard('7', 'hand', '1', { left: 0, top: 0, width: 60, height: 84 });
    const request = captureFlight(handToGrave)!;
    cancelFlightFrom(1, 'hand', 7);
    expect(takeCancelled(request)).toBe(true);
    expect(takeCancelled(request)).toBe(false);
  });
});

describe('queueOwnFlight', () => {
  beforeEach(() => {
    placeCard('7', 'hand', '1', { left: 0, top: 0, width: 60, height: 84 });
  });

  it('flies a move the player made from a menu or a button', () => {
    queueOwnFlight(1, handToGrave);
    expect(takeFlightRequests()).toHaveLength(1);
  });

  it('does not fly a card the player just dropped', () => {
    vi.useFakeTimers();
    noteCardDrop();
    queueOwnFlight(1, handToGrave);
    expect(takeFlightRequests()).toHaveLength(0);
    vi.advanceTimersByTime(1000);
    queueOwnFlight(1, handToGrave);
    expect(takeFlightRequests()).toHaveLength(1);
  });
});
