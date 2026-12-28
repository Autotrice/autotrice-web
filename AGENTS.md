# webatrice (web client)

npm workspaces + Turborepo: `packages/webatrice` (React app), `packages/datatrice` (Redux store/game
state), `packages/sockatrice` (WebSocket transport + generated protobuf). Work branches from and
targets `develop` (the GitHub default still says `main`; that is the release branch).
Server/rules engine is the sibling repo `Autotrice/autotrice` (branch `develop`).

This file is the shared guide for every coding agent (Claude Code loads it via `CLAUDE.md`).

## Read only what the task needs
Detailed conventions live in scoped files under `.github/instructions/`. Copilot loads them by `applyTo`;
other agents don't, so read the one matching the area you edit, not all of them.

| Editing | Read |
|---|---|
| `packages/webatrice/src/features/game/` | `webatrice-game.instructions.md` |
| `packages/webatrice/src/store/` | `webatrice-store.instructions.md` |
| other `packages/webatrice/` | `webatrice.instructions.md` (long — grep the section) |
| `packages/datatrice/` | `datatrice.instructions.md` (+ `-game`, `-store`) |
| `packages/sockatrice/` | `sockatrice.instructions.md` (+ `-transport`) |
| any `*.spec.ts` | the matching `*-testing.instructions.md` |

Rules UI principles: `docs/rules-design-approach.md`.
What to work on first: open issues by priority label (`p0:urgent` drops everything); `docs/labels.md` also says
how to label untagged issues.

## Layers and where tests go
- `packages/sockatrice` (`@autotrice/sockatrice`): transport and generated protobuf. It imports no other package.
- `packages/datatrice` (`@autotrice/data`): Redux store and game state. It may import sockatrice, never webatrice.
- `packages/webatrice` (`@autotrice/web`): the React app. It may import both.
- Unit tests sit next to the code as `*.spec.ts(x)`; integration tests run with each package's
  `vitest.integration.config.ts`.

## Don't read
`node_modules/`, `dist/`, `build/`, `.turbo/`, `vendor/`, `package-lock.json`,
`packages/webatrice/src/i18n-default.json`, `packages/webatrice/scripts/i18n-baseline.json`, `packages/sockatrice/src/generated/`.
Big specs (e.g. `game.reducer.spec.ts`, 130 KB): grep, then read ranges.

## Build, test, done
Always use the quiet wrapper from the repo root. Raw vitest/tsc output costs tens of thousands of tokens.
```
scripts/claude/check.sh test [filter]                 # unit tests, webatrice; -p data|sockatrice for the others
scripts/claude/check.sh lint|typecheck|integration [-p pkg]
scripts/claude/check.sh golden                        # lint + i18n + unit + integration, every package
```
On a fresh checkout run `npx turbo run build --filter=@autotrice/data...` once first: the wrapper calls
vitest/tsc directly, which resolve `@autotrice/*` from the packages' `dist/`.
- **While iterating:** run only the tests you are changing (`check.sh test <filter>`).
- **Before opening the PR:** run `check.sh golden` and `check.sh typecheck`. New UI strings need i18n keys
  (`npm run translate`, commit `i18n-default.json`).
- **Leave the rest to CI.** `CI` runs typecheck, lint, unit and integration tests with coverage on each PR.

## Building reusable pieces
Same approach as the server (`Autotrice/autotrice` `docs/reusable-blocks.md`):
- Look for an existing selector, hook or component before writing your own.
- One rule lives in one place (a selector or helper), never copied into each component that needs it.
- The third copy of a helper becomes a shared one. A real difference between two uses becomes a named parameter,
  not a copy.

## Conventions
- One change = one PR, branched from and targeting `develop`.
- PR titles (they become the squash commit) and commit subjects follow Conventional Commits:
  `type(scope): summary`, type one of `feat`, `fix`, `perf`, `refactor`, `docs`, `test`, `ci`,
  `chore`, `build`, `style`, `revert`. Mark a breaking change with `!` (`feat(game)!: …`) or a
  `BREAKING CHANGE:` footer. Release versions are derived from these (docs/releasing.md).
- Server-owned state comes from the server snapshot; never keep a parallel client copy.
- Desktop Cockatrice behaviour is the spec for non-rules features.
- A change either changes behaviour or moves code, never both. Behaviour changes start with a failing test.
- Don't credit an agent anywhere: no agent `Co-Authored-By`/`Signed-off-by` or "Generated with" lines in commits or
  the PR body, and no agent account as commit author. The `No agent attribution` check fails the PR.

## Writing issues

Follow `docs/writing-issues.md`. In short:
- Search open issues for the same general case first. If one exists, add your case to it.
- Name the shared code path or rule, not the card. Cards go under Example, with any others on the same path.
- Sections: Problem / Example / Expected / Tests, then `Supersedes #…` or `Related: #…`, and how it was found (`read on develop at <sha>; not run`).
- When a general issue replaces a narrow one, close the narrow one with "Superseded by #N, which covers the general case: …". Never close an issue an open PR says it fixes; link it instead.
- Player reports keep their submission IDs, game IDs and versions.

## Performance & caching (large Commander boards)
Commander games routinely reach 150–800+ permanents/tokens on the battlefield.
- Keep Redux selectors and battlefield/zone layout computations memoized and O(N) — avoid per-card full-board
  scans or fresh array/object allocations on unrelated store updates.
- Fire server rules queries (`Command_QueryValidTargets`, `Command_QueryCardSupport`) strictly on demand
  (aim, stack hover, cast), never passively or per rendered card.
- Avoid stale-cache bugs: never cache a parallel client copy of server-owned rules state (P/T, keywords,
  triggers, prompts, combat, stack order); derive from the Redux store so reconnects, undos, and manual
  overrides always stay in sync. Any memoized selector must key on the exact slice/card fields it reads.
