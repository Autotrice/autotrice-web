/**
 * The scheduler spaces Scryfall's two-a-second methods 500ms apart, and a by-name lookup waits a few
 * milliseconds to share one `/cards/collection` call. Both are module state, so a spec that looks cards up
 * runs on a fake clock that carries on from where the previous test's ended.
 */
export const SCRYFALL_SETTLE_MS = 1100;

let clock = Date.now();

export function startScryfallClock(): void {
  vi.useFakeTimers();
  clock = Math.max(clock, Date.now() + 1000);
  vi.setSystemTime(clock);
}

export function stopScryfallClock(): void {
  clock = Math.max(clock, Date.now());
  vi.useRealTimers();
}

/** Lets the fake clock run `ms` (default: one batch window plus a request spacing), then returns the request's outcome. */
export async function settled<T>(request: Promise<T>, ms = SCRYFALL_SETTLE_MS): Promise<T> {
  const outcome = request.then((value) => ({ value }), (error: unknown) => ({ error }));
  await vi.advanceTimersByTimeAsync(ms);
  const result = await outcome;
  if ('error' in result) {
    throw result.error;
  }
  return result.value;
}
