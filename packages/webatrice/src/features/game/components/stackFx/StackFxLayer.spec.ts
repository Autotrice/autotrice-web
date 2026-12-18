import * as flights from '../ui/CardFlights/cardFlightStore';
import { recordCountered, recordDeparture, settleDepartures, setStackFxGame, stackFxMiddleware } from './StackFxLayer';

const RECT = DOMRect.fromRect({ x: 0, y: 0, width: 60, height: 84 });

beforeEach(() => {
  Object.defineProperty(HTMLElement.prototype, 'animate', {
    configurable: true,
    writable: true,
    value: () => ({ finished: new Promise(() => undefined) }) as Animation,
  });
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
  setStackFxGame(null);
  delete (HTMLElement.prototype as { animate?: unknown }).animate;
});

const shown = (testId: string) => document.querySelectorAll(`[data-testid="${testId}"]`).length;

describe('settling cards that left the stack', () => {
  it('resolves a card in a burst of light', () => {
    recordDeparture({ playerId: 1, cardId: 5, rect: RECT, image: null });
    vi.runAllTimers();
    expect(shown('stack-resolve')).toBe(1);
    expect(shown('stack-shatter')).toBe(0);
  });

  it('shatters a card the server reports countered in the same batch, and stops its flight', () => {
    const cancel = vi.spyOn(flights, 'cancelFlightFrom');
    recordDeparture({ playerId: 1, cardId: 5, rect: RECT, image: 'art.jpg' });
    recordCountered(5);
    vi.runAllTimers();
    expect(shown('stack-shatter')).toBe(1);
    expect(shown('stack-resolve')).toBe(0);
    expect(cancel).toHaveBeenCalledWith(1, 'stack', 5);
  });

  it('forgets a counter once its batch is settled', () => {
    recordCountered(5);
    settleDepartures();
    recordDeparture({ playerId: 1, cardId: 5, rect: RECT, image: null });
    vi.runAllTimers();
    expect(shown('stack-resolve')).toBe(1);
  });
});

describe('stackFxMiddleware', () => {
  it('passes every action on, and looks only at the shown game\'s', () => {
    const next = vi.fn((action: unknown) => action);
    const getState = vi.fn(() => ({}));
    const run = stackFxMiddleware({ dispatch: vi.fn(), getState })(next);
    run({ type: 'games/cardMoved', payload: { gameId: 1 } });
    setStackFxGame(2);
    run({ type: 'games/cardMoved', payload: { gameId: 1 } });
    expect(getState).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledTimes(2);
  });
});
