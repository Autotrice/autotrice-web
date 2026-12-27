# Autotrice Web

**Autotrice Web** (`Autotrice/autotrice-web`) is the companion React/TypeScript web client for [Autotrice](https://github.com/Autotrice/autotrice) (live at https://commander.tasogare.moe/), forked from [Cockatrice/Webatrice](https://github.com/Cockatrice/Webatrice).

It connects to a Servatrice server over WebSockets + Protobuf and supports both classic manual Cockatrice table play and opt-in rules-assisted Commander games (**Automate card effects**).

## Rules-Assisted Play & Client Features

- **Shared Stack & Targeting:** Unified stack panel with trigger offers, target chips/arrows, hover arrow isolation, and legal-target highlighting while aiming or hovering spells.
- **Server-Driven Decision Prompts & `ActionRail`:** Docked prompts and choices for scry, surveil, dig/library search, player/number/modal picks, and free-text card naming (`PICK_TEXT`).
- **Guided Combat:** Combat bar and target chips for declaring attackers against players, planeswalkers, and battles, assigning blockers, and stepping through combat damage.
- **Mana Payment & Atomic Undo:** Interactive mana payment dialog (X values, cost reductions, kicker and alternative costs) plus one-click undo (`Command_UndoResolve` / `Command_UndoMana`).
- **Board State & Submissions:** Turn-bar display for lasting effects and emblems, double-faced card/Saga/counter states, card automation support badges, and public deck/gap/bug submission pages.
- **Full Manual Fallback:** Moving cards by hand, editing P/T or counters, drawing arrows, and overriding advisory refusals remain available at all times.

## Monorepo & Application Architecture

![Application Architecture](architecture/simple.png?raw=true "Application Architecture")

See [architecture/](architecture/) for the full diagram set and `npm run diagram` scripts.

| Path | Package / Role |
|---|---|
| `packages/sockatrice` | `@autotrice/sockatrice` — WebSocket transport and generated TypeScript Protobuf bindings |
| `packages/datatrice` | `@autotrice/data` — Redux Toolkit state store, reducers, selectors, and RxJS protocol streams |
| `packages/webatrice` | `@autotrice/web` — React + MUI web client SPA (`src/features/game/` holds the rules-aware board UI) |
| `vendor/cockatrice` | Sparse checkout (`libcockatrice_protocol/`) of [Autotrice/autotrice](https://github.com/Autotrice/autotrice) for Protobuf codegen |

## Stack & Supported Browsers

- **Stack:** React 19, TypeScript 6, [Vite](https://vite.dev/) 8, Redux Toolkit, RxJS, MUI v9, Vitest 5, Playwright.
- **Supported browsers:** Chrome/Edge 111+, Firefox 114+, and Safari 16.4+ (macOS and iOS), declared in `packages/webatrice/package.json` `browserslist` and targeted by `vite.config.ts`.
- **Startup preflight & HTTPS:** Before the bundle downloads, `packages/webatrice/public/preflight.js` checks for required Web APIs (modern ES syntax, ES modules, BigInt, WebSocket, IndexedDB, ResizeObserver, etc.). Serve over `https://` (or `localhost`) so Web Crypto (client-side password hashing) and Clipboard APIs stay enabled.

## Getting Started

### Prerequisites
- Node.js and npm (`npm@10`)

```bash
npm install
npm start
```

`npm install` runs the root `prepare` hook (`assets:submodule`, `proto:generate` in `@autotrice/sockatrice`, `prebuild` in `@autotrice/web`, and Husky). `npm start` runs Turborepo (`turbo run dev --filter @autotrice/web...`) and opens [http://localhost:5173](http://localhost:5173).

## Scripts

### Dev & build
- `npm start` — build workspace dependencies and start the Vite dev server
- `npm run build` — production build of `@autotrice/web` into `packages/webatrice/build/`
- `npm run preview` — serve the built production output locally

### Quality
- `npm run typecheck` — TypeScript checks across workspace packages (including `e2e` and `layout-tests`)
- `npm run lint` — ESLint (`--max-warnings 0` in `@autotrice/web`)
- `npm run check:path-case` — verify case-consistent import paths
- `npm run i18n:check -w @autotrice/web` — validate translation keys and catalogs
- `npm run golden` — run workspace `golden` checks (`lint`, `i18n:check`, unit tests, integration tests)

### Tests
- `npm test` — unit test suite via Turborepo + Vitest
- `npm run test:integration` — integration specs across workspace packages
- `npm run test:scenarios -w @autotrice/web` — game scenario specs
- `npm run test:layout -w @autotrice/web` — Playwright board-layout regression tests
- `npm run test:rules-e2e -w @autotrice/web` — Playwright rules end-to-end suite
- `npm run test:e2e` — full Docker Servatrice + Playwright E2E suite

### Protocol, i18n & diagrams
- `npm run assets:submodule` — initialize and sparse-checkout `vendor/cockatrice` (`libcockatrice_protocol/`)
- `npm run -w @autotrice/sockatrice proto:generate` — regenerate TypeScript Protobuf bindings
- `npm run translate -w @autotrice/web` — merge `*.i18n.json` files into `packages/webatrice/src/i18n-default.json`
- `npm run diagram` — regenerate PNG architecture diagrams in [architecture/](architecture/)

## Generated Files

Don't edit generated outputs by hand:

| File / Directory | Tracked? | Notes |
|---|---|---|
| `packages/sockatrice/src/generated/` | Generated locally | TypeScript Protobuf bindings from `vendor/cockatrice/libcockatrice_protocol/` via `proto:generate` |
| `packages/webatrice/public/version.txt` | Gitignored | Current git commit hash written by `packages/webatrice/prebuild.js` and served at `/version.txt` |
| `packages/webatrice/src/i18n-default.json` | **Committed** | Merged i18n catalog written by `prebuild.js`; regenerate with `npm run translate -w @autotrice/web` and commit if changed |

## Documentation & Further Reading

- [docs/rules-design-approach.md](docs/rules-design-approach.md) — client companion to [Autotrice `docs/rules-design-approach.md`](https://github.com/Autotrice/autotrice/blob/develop/docs/rules-design-approach.md)
- [docs/cockatrice-parity.md](docs/cockatrice-parity.md) — desktop Cockatrice feature parity notes
- [docs/private-server.md](docs/private-server.md) — private Servatrice deployment notes
- [docs/labels.md](docs/labels.md) — issue priority labels (`p0:urgent`…`p4:lowest`) and how agents pick and label work
- [docs/writing-issues.md](docs/writing-issues.md) — how to write issues: one per general case, not one per card
- [architecture/](architecture/) — system and protocol flow diagrams
- [.github/instructions/](.github/instructions/) — workspace instruction guides (`webatrice.instructions.md`, `datatrice.instructions.md`, `sockatrice.instructions.md`)
- [Autotrice Wiki](https://github.com/Autotrice/autotrice/wiki) — [Roadmap](https://github.com/Autotrice/autotrice/wiki/Roadmap), [Remaining Slices](https://github.com/Autotrice/autotrice/wiki/Remaining-Slices), and [Coverage Overview](https://github.com/Autotrice/autotrice/wiki/Coverage-Overview)

## Contributing & License

- Branch from `develop` and open the PR against `develop` (and batch `vendor/cockatrice` protocol bumps cleanly when syncing new server fields).
- Title the PR, and write commit subjects, as [Conventional Commits](https://www.conventionalcommits.org/): `type(scope): summary`, for example `feat(game): show the opening hand dialog` or `fix(decks): keep foil on import`. PRs are squash-merged, so the title becomes the commit, and release versions are derived from these commits. See [docs/releasing.md](docs/releasing.md#commit-messages).
- Verify `typecheck`, `lint`, `i18n:check`, and Vitest specs before opening a PR.
- Commits and PRs must not include AI `Co-authored-by` or `Generated with` attribution lines (enforced by [.github/workflows/no-agent-attribution.yml](.github/workflows/no-agent-attribution.yml)).
- Licensed under GPL-2.0-only (see [LICENSE](LICENSE)). Autotrice Web is a fork of [tasogare-digitalily/webatrice](https://github.com/tasogare-digitalily/webatrice), itself derived from [Cockatrice/Webatrice](https://github.com/Cockatrice/Webatrice).

## Legal

Autotrice is unofficial Fan Content permitted under the Fan Content Policy. Not approved/endorsed by Wizards. Portions of the materials used are property of Wizards of the Coast. ©Wizards of the Coast LLC.

Autotrice is an unofficial fan project, not affiliated with or endorsed by Wizards of the Coast or the Cockatrice project. Card data and images are provided by Scryfall.

## Site links (deploy-time settings)

Two optional settings in `window.Cockatrice.env` (`packages/webatrice/public/env.js`, overwritten at deploy time from Actions variables of the same name in `.github/workflows/deploy.yml`) control a small, low-emphasis row of links on the login page and the lobby. Both must be `https://` URLs; anything else is ignored.

| Setting | Effect |
| --- | --- |
| `RR_DONATE_URL` | When set (for example `https://example.org/donate`), shows a "Support the server" link. Unset or invalid: no link at all. Donating never unlocks anything and nothing prompts for it. |
| `RR_SOURCE_URL` | Target of the "Source code (GPL)" link. Defaults to `https://github.com/Autotrice/autotrice-web`. |

The lobby also has a collapsed "Official Magic: The Gathering links" panel: plain links to Wizards of the Coast's own sites plus up to five upcoming sets from Scryfall's `/sets` (cached for 24 hours). It carries no affiliate parameters and no Wizards artwork or logos.

## MTG Arena event notes (optional, off by default)

When someone sets up a draft (the draft lobby's set picker) or opens a prerelease/sealed kit for a set that has a limited event on MTG Arena right now, the client can show a short, dismissible note such as "Example Set draft is running on MTG Arena until Jan 21, 2030. Play on Arena", linking to Wizards' announcement. An event starting within 7 days is mentioned as upcoming. The note is **advisory only**: nothing is blocked, disabled or changed.

It is **off by default**. Enable it by setting `RR_ARENA_EVENTS_URL` in `window.Cockatrice.env` (`packages/webatrice/public/env.js`, or the Actions variable of the same name in `.github/workflows/deploy.yml`) to either:

- a same-origin path such as `/arena-events.json`, a file your deploy drops next to the app, or
- an `https://` URL (the host must allow CORS for your site's origin).

Unset or invalid: no note and no network request. The list is fetched once, the first time a set-up screen opens, and kept for the page session; a failed request or a malformed file just means no note. The list is maintained by hand by the operator; the client does not scrape any site.

The file is a JSON array, or `{ "events": [...] }`, of entries like [docs/arena-events.example.json](docs/arena-events.example.json) (fake data):

| Field | Required | Meaning |
| --- | --- | --- |
| `setCode` | yes | The set's code, as Scryfall spells it (`dsk`); compared case-insensitively. |
| `setName` | no | Shown in the note; defaults to the set's name in the picker. |
| `format` | yes | `draft`, `sealed`, `cube` or `other`. A note in the draft lobby prefers a `draft` entry, a kit a `sealed` one. |
| `name` | yes | The event's name (link tooltip). |
| `start`, `end` | yes | ISO 8601 date-times with a time zone (`2030-01-07T16:00:00Z` or `…-07:00`). Active while `start <= now < end`. |
| `url` | yes | Wizards' announcement: an `https://` link on `wizards.com` or a subdomain. |

Entries that fail any check are dropped; the rest still apply. Dates are shown in the user's locale.

Prerelease set-up (the Create game dialog's prerelease preset, the prerelease lobby before round 1, and the prerelease kit dialog) also always shows a plain "Find a prerelease at a local store" link to Wizards' store and event locator (`https://locator.wizards.com/`); it needs no configuration.

## Privacy notes for operators

- **Registration data.** When a user registers, the client sends the username, the password (hashed where the server supports it), an email address and an optional country. The registration form requires the email (used to activate and recover the account). It does not ask for or send a real name; the protocol field is sent empty.
- **Guests need no account.** Anyone can play without registering: "Play as guest" on the login page signs in with just a username and no password or email. Guests get the whole game, deck building included, but Servatrice gives unregistered users no server deck storage, so a guest's decks are kept only in that browser (IndexedDB database `AutotriceGuestDecks`, or memory for the tab where the browser blocks site storage). They are not sent to your server except as the deck list a guest picks for a game. Clearing site data deletes them; the Decks page tells guests so and offers .cod downloads as a backup. Keep unregistered logins allowed (`authentication/regonly=false`) if you want the game freely playable without email.
- **Analytics are off by default.** No analytics script loads unless you set `RR_GA_KEY` (a Google Analytics 4 measurement id) in `public/env.js` at deploy time. Even then the client skips analytics for browsers that send Do Not Track or Global Privacy Control.
- **If you set `RR_GA_KEY`** you are responsible for publishing a privacy notice and obtaining consent where the law requires it (for example under the GDPR/ePrivacy rules or CCPA/CPRA).
- Account data is stored by the server you connect to, not by this client; the server operator is responsible for it.
