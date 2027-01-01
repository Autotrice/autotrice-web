# Datatrice

Redux Toolkit server-data layer for [Sockatrice](https://github.com/Autotrice/autotrice-web/tree/develop/packages/sockatrice#readme)-based webclients (Cockatrice ecosystem).

Datatrice owns the **server data** slices of a Cockatrice webclient's Redux store: `server`, `rooms`, and `games`. It also internalizes the Sockatrice-to-store bridge (the `*ResponseImpl` classes), so consumers can wire a `WebClient` to a store in one call:

```ts
import { createStore, attachResponseHandlers, server } from '@autotrice/data';
import { WebClient } from '@autotrice/sockatrice';

const store = createStore();
const client = new WebClient(attachResponseHandlers(store), CLIENT_CONFIG, CLIENT_OPTIONS);

const buddies = server.selectors.selectBuddyList(store.getState());
```

## Install

Datatrice is published to **GitHub Packages** under the `@autotrice` scope as `@autotrice/data`. Add this to your project's `.npmrc`:

```
@autotrice:registry=https://npm.pkg.github.com
```

Versions published before the scope move remain available as `@cockatrice/datatrice`.

…and authenticate with a GitHub personal access token that has the `read:packages` scope (see [GitHub's docs][gh-pkg-auth]). Then:

```sh
npm install @autotrice/data @autotrice/sockatrice @reduxjs/toolkit
```

`@autotrice/sockatrice` and `@reduxjs/toolkit` are peer dependencies; `react` + `react-redux` are optional peers (only needed if you use `@autotrice/data/react`).

[gh-pkg-auth]: https://docs.github.com/en/packages/working-with-a-github-packages-registry/working-with-the-npm-registry#authenticating-to-github-packages

## Development (inside the Autotrice Web monorepo)

Datatrice lives at `packages/datatrice/` in the [Autotrice Web monorepo](https://github.com/Autotrice/autotrice-web). After cloning and `npm install` at the root:

```sh
npm run -w @autotrice/data test
npm run -w @autotrice/data build
```

Datatrice's build depends on Sockatrice's `dist/`, so run `npm run -w @autotrice/sockatrice build` first if you're starting from a clean checkout.

## Semver policy

A **major** bump is required when any of these change:

- The `Enriched.*` shapes consumers depend on (these embed Sockatrice protobuf types, so a Sockatrice **major** typically forces a Datatrice **major** too — author a paired changeset).
- The `App.*` enum surface.
- `attachResponseHandlers` or any exported store/action/selector signature.
- Any export reachable via the `exports` map (`.`, `./react`, `./types`, `./testing`).

**Minor** bumps cover additive exports and new optional fields. **Patch** bumps cover bug fixes and internal refactors with no surface change. A Sockatrice **minor** automatically cascades a Datatrice **minor** via Changesets (`updateInternalDependencies: minor`).

## Public API

- `createStore(options?)` — returns a configured RTK store with listeners pre-registered.
- `rootReducer` — for consumers embedding Datatrice in a larger `combineReducers`.
- `attachResponseHandlers(store)` — returns a `WebsocketTypes.IWebClientResponse` wired to the given store.
- `isSerializable`, `storeMiddlewareOptions` — middleware helpers. The store ships with RTK's dev invariant checks disabled: state and actions carry protobuf messages at server scale, and the O(state)-per-dispatch walks froze dev sessions on busy servers. `isSerializable` remains exported for consumers that re-enable a scoped serializable check.
- `server`, `rooms`, `games` — per-slice `{ actions, selectors }` namespaces.

Opt-in React glue via `@autotrice/data/react`:

- `<StoreProvider store={...}>` — `react-redux` wrapper.
- `useAppSelector`, `useAppDispatch` — typed hooks.

Re-exported Sockatrice types via `@autotrice/data/types`.

## License

GPL-2.0-or-later. See [LICENSE](./LICENSE).
