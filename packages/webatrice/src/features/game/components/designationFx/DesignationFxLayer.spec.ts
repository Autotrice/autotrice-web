import { createStore, games } from '@autotrice/data';
import { makeGameEntry, makePlayerEntry, makePlayerProperties, makeState } from '@autotrice/data/testing';

import { designationFxMiddleware, designationTransfers, setDesignationFxGame } from './DesignationFxLayer';
import type { RootState } from '@app/store';

let finish: () => void;

beforeEach(() => {
  const finished = new Promise<void>((resolve) => {
    finish = resolve;
  });
  Object.defineProperty(HTMLElement.prototype, 'animate', {
    configurable: true,
    writable: true,
    value: () => ({ finished }) as unknown as Animation,
  });
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
  setDesignationFxGame(null);
  delete (HTMLElement.prototype as { animate?: unknown }).animate;
});

type Holders = { monarch?: number; initiative?: number };

function state({ monarch, initiative }: Holders): RootState {
  const player = (id: number) => ({ properties: { monarch: id === monarch, initiative: id === initiative } });
  return { games: { games: { 1: { players: { 1: player(1), 2: player(2) } } } } } as unknown as RootState;
}

const shown = (kind: string) => document.querySelectorAll(`[data-testid="designation-flight-${kind}"]`).length;

function drawSeats(): void {
  vi.spyOn(Element.prototype, 'getBoundingClientRect')
    .mockReturnValue(DOMRect.fromRect({ x: 100, y: 300, width: 20, height: 20 }));
  [1, 2].forEach((id) => {
    const seat = document.createElement('div');
    seat.innerHTML = `<div data-arrow-target-kind="player" data-arrow-target-player-id="${id}"></div>`;
    document.body.appendChild(seat);
  });
}

/** Runs one action per step through the middleware, moving the holders as given. */
function play(start: Holders, ...steps: Holders[]) {
  let current = state(start);
  let following = current;
  const next = vi.fn((action: unknown) => {
    current = following;
    return action;
  });
  const run = designationFxMiddleware({ dispatch: vi.fn(), getState: () => current })(next);
  steps.forEach((step) => {
    following = state(step);
    run({ type: 'games/playerPropertiesUpdated', payload: { gameId: 1 } });
  });
  return { next, run };
}

/** The two animation frames the flight waits for. */
const draw = () => vi.advanceTimersByTime(50);

describe('designationTransfers', () => {
  it('finds a designation passing from one player to another', () => {
    expect(designationTransfers(state({ monarch: 1 }), state({ monarch: 2 }), 1))
      .toEqual([{ kind: 'monarch', from: 1, to: 2 }]);
  });

  it('finds both at once', () => {
    expect(designationTransfers(state({ monarch: 1, initiative: 2 }), state({ monarch: 2, initiative: 1 }), 1))
      .toEqual([{ kind: 'monarch', from: 1, to: 2 }, { kind: 'initiative', from: 2, to: 1 }]);
  });

  it('ignores a first claim, a clear and no change', () => {
    expect(designationTransfers(state({}), state({ monarch: 2 }), 1)).toEqual([]);
    expect(designationTransfers(state({ monarch: 1 }), state({}), 1)).toEqual([]);
    expect(designationTransfers(state({ monarch: 1 }), state({ monarch: 1 }), 1)).toEqual([]);
  });
});

describe('designationFxMiddleware', () => {
  it('passes every action on, and looks only at the shown game\'s', () => {
    const next = vi.fn((action: unknown) => action);
    const getState = vi.fn(() => ({}));
    const run = designationFxMiddleware({ dispatch: vi.fn(), getState })(next);
    run({ type: 'games/playerPropertiesUpdated', payload: { gameId: 1 } });
    setDesignationFxGame(2);
    run({ type: 'games/playerPropertiesUpdated', payload: { gameId: 1 } });
    expect(getState).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledTimes(2);
  });

  it('flies the crown between seats and removes it once it lands', async () => {
    drawSeats();
    setDesignationFxGame(1);
    const { next } = play({ monarch: 1 }, { monarch: 2 });
    draw();
    expect(next).toHaveBeenCalledTimes(1);
    expect(shown('monarch')).toBe(1);
    finish();
    await vi.advanceTimersByTimeAsync(0);
    expect(shown('monarch')).toBe(0);
  });

  it('pairs a loss with a gain sent as two events of one message', () => {
    drawSeats();
    setDesignationFxGame(1);
    play({ initiative: 2 }, {}, { initiative: 1 });
    draw();
    expect(shown('initiative')).toBe(1);
  });

  it('does not fly a claim made after the loss\'s message was handled', () => {
    drawSeats();
    setDesignationFxGame(1);
    let current = state({ monarch: 1 });
    let following = state({});
    const run = designationFxMiddleware({ dispatch: vi.fn(), getState: () => current })((action) => {
      current = following;
      return action;
    });
    const action = { type: 'games/playerPropertiesUpdated', payload: { gameId: 1 } };
    run(action);
    vi.advanceTimersByTime(1);
    following = state({ monarch: 2 });
    run(action);
    draw();
    expect(shown('monarch')).toBe(0);
  });

  it('does not fly a first claim, a clear, or a designation that returns to its holder', () => {
    drawSeats();
    setDesignationFxGame(1);
    play({}, { monarch: 2 });
    play({ monarch: 1 }, {});
    vi.advanceTimersByTime(1);
    play({ monarch: 1 }, {}, { monarch: 1 });
    draw();
    expect(shown('monarch')).toBe(0);
  });

  it('follows the server\'s property events through the real store', () => {
    drawSeats();
    setDesignationFxGame(1);
    const seat = (playerId: number, monarch: boolean) =>
      makePlayerEntry({ properties: makePlayerProperties({ playerId, monarch }) });
    const store = createStore({
      preloadedState: { games: makeState({ games: { 1: makeGameEntry({ players: { 1: seat(1, true), 2: seat(2, false) } }) } }) },
      additionalMiddleware: [designationFxMiddleware],
    });
    const change = (playerId: number, monarch: boolean) => store.dispatch(games.Actions.playerPropertiesChanged({
      gameId: 1, playerId, properties: makePlayerProperties({ playerId, monarch }),
    }));
    change(1, false);
    change(2, true);
    draw();
    expect(shown('monarch')).toBe(1);
  });
});
