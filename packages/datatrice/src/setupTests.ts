// Global test hooks of the unit suite (vitest.config.ts, `setupFiles`).

// The game actions stamp `timeReceived` when they are created (`withEventTime`), so an action a spec builds to compare
// with a dispatched one could be a millisecond off. Every test starts with the clock stopped; timers keep running. A
// spec that needs the time to move calls `vi.useFakeTimers` or `vi.setSystemTime` itself.
beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-01-01T00:00:00Z'), toFake: ['Date'] });
});

afterEach(() => {
  vi.useRealTimers();
});
