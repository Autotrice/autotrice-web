# webatrice (web client)

npm workspaces + Turborepo: `packages/webatrice` (React app), `packages/datatrice` (Redux store/game
state), `packages/sockatrice` (WebSocket transport + generated protobuf). Default branch `main`.
Server/rules engine is the sibling repo `../cockatrice-commander` (branch `commander-rules`).

## Read only what the task needs
Detailed conventions live in scoped files under `.github/instructions/` (Copilot-style `applyTo`).
Claude does not auto-load them: read the one matching the area you edit, not all of them.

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

## Don't read
`node_modules/`, `dist/`, `build/`, `.turbo/`, `vendor/`, `package-lock.json`,
`packages/webatrice/src/i18n-default.json`, `packages/webatrice/scripts/i18n-baseline.json`, `packages/sockatrice/src/generated/`.
Big specs (e.g. `game.reducer.spec.ts`, 130 KB): grep, then read ranges.

## Checks (always via the quiet wrapper)
```
scripts/claude/check.sh test [filter]          # vitest, webatrice; -p datatrice|sockatrice for others
scripts/claude/check.sh lint|typecheck|integration [-p pkg]
scripts/claude/check.sh golden                 # full gate before a PR
```
On a fresh checkout run `npx turbo run build --filter=@autotrice/data...` once first: the wrapper calls
vitest/tsc directly, which resolve `@autotrice/*` from the packages' `dist/`.
New UI strings need i18n keys (`npm run translate`, commit `i18n-default.json`).

## Conventions
- One change = one PR, branched from and targeting `develop`.
- PR titles (they become the squash commit) and commit subjects follow Conventional Commits:
  `type(scope): summary`, type one of `feat`, `fix`, `perf`, `refactor`, `docs`, `test`, `ci`,
  `chore`, `build`, `style`, `revert`. Mark a breaking change with `!` (`feat(game)!: …`) or a
  `BREAKING CHANGE:` footer. Release versions are derived from these (docs/releasing.md).
- Server-owned state comes from the server snapshot; never keep a parallel client copy.
- Desktop Cockatrice behaviour is the spec for non-rules features.

## Performance & caching (large Commander boards)
Commander games routinely reach 150–800+ permanents/tokens on the battlefield.
- Keep Redux selectors and battlefield/zone layout computations memoized and O(N) — avoid per-card full-board
  scans or fresh array/object allocations on unrelated store updates.
- Fire server rules queries (`Command_QueryValidTargets`, `Command_QueryCardSupport`) strictly on demand
  (aim, stack hover, cast), never passively or per rendered card.
- Avoid stale-cache bugs: never cache a parallel client copy of server-owned rules state (P/T, keywords,
  triggers, prompts, combat, stack order); derive from the Redux store so reconnects, undos, and manual
  overrides always stay in sync. Any memoized selector must key on the exact slice/card fields it reads.
