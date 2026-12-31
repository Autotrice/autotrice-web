---
applyTo: "packages/datatrice/**/*.spec.ts,packages/datatrice/**/*.spec.tsx,packages/datatrice/integration/**"
---

# Testing instructions

## Test fixtures

`@autotrice/data/testing` re-exports Redux state-shape factories — use these to seed `preloadedState` for unit tests. **Proto message builders live in `@autotrice/sockatrice/testing`**, not here. `makeUser` / `makeGame` exist in both `fixtures/rooms` and `fixtures/server`; the rooms-flavoured versions carry the richer defaults (`gameId`, `roomId`, `description`) and are the canonical export at the barrel. Specs that need the leaner server-flavoured `makeGame` import directly from `./fixtures/server`.

## Time

`src/setupTests.ts` stops the clock (`Date` only) before every unit test, so an action built to compare with a dispatched one carries the same `timeReceived`. Don't freeze it again per test; call `vi.setSystemTime` or `vi.useFakeTimers` only when the test needs the time to move.
