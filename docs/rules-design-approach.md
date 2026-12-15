# Rules automation: webatrice design approach

This is the client-side companion to the canonical design doc in the server repository:

- **Canonical design approach:** [cockatrice-commander `docs/rules-design-approach.md`](https://github.com/DanFLewis/cockatrice-commander/blob/commander-rules/docs/rules-design-approach.md) — shared principles for both Servatrice and webatrice.
- **Server interpreter & subsystem decisions:** [cockatrice-commander `docs/forge-rules.md`](https://github.com/DanFLewis/cockatrice-commander/blob/commander-rules/docs/forge-rules.md)
- **Protocol number registry:** [cockatrice-commander `docs/proto-registry.md`](https://github.com/DanFLewis/cockatrice-commander/blob/commander-rules/docs/proto-registry.md)
- **Forge coverage queue:** [cockatrice-commander `docs/forge-coverage.md`](https://github.com/DanFLewis/cockatrice-commander/blob/commander-rules/docs/forge-coverage.md)

Read the canonical doc before designing a new rules slice. This file adds the webatrice-specific rules, UI conventions, and client/server boundaries so the two repos stay aligned without duplicating the server principles.

## Shared principles (summary)

Full rationale lives in [cockatrice-commander `docs/rules-design-approach.md`](https://github.com/DanFLewis/cockatrice-commander/blob/commander-rules/docs/rules-design-approach.md). In short:

1. **Manual play always works.** Every stock Cockatrice action (move, tap, counters, P/T, arrows, phase changes) stays available and wins over automation.
2. **Advise, don't block.** Show server issues inline and offer the `force` path ("Declare anyway") where the server provides one; never gate manual play on tracked state (stack order, priority, SBAs).
3. **No shadow state.** Continuous rules state is derived on the server; ephemeral server tracking is pruned automatically on zone, turn, or manual changes.
4. **When unsure, leave it manual.** Unsupported cards/abilities stay manual; mixed spell chains partially resolve with a `CARD_PARTIALLY_RESOLVED` warning.
5. **Every automated action undoes as a unit.** Resolved spells/triggers, combat damage steps, and mana taps/payments expose atomic undo.
6. **Effects run on explicit commands.** Manual moves never resolve effects (only enter-state replacements, offered-trigger tokens, and static recomputes run on manual moves).
7. **Hidden information stays hidden.** Hidden zones go through private-reveal / responder-only prompt payloads.
8. **Bounded output.** Fan-out actions are capped server-side (e.g. `TRIGGER_FLOOD_CAPPED`).
9. **Forge scripts are read at runtime on the server.** Never copy GPL-3 Forge scripts into this repo.
10. **Rules are generic, never per card.** Neither server nor client code branches on card names.
11. **Large-board performance and safe caching.** Commander pods reach 150–800+ permanents/tokens: server
    reads stay scoped (`BoardEvalScope`) and pre-filtered, client selectors stay memoized and O(N), and
    caches never outlive mutations or shadow server-owned state.

## Webatrice-specific rules

### 1. Server snapshot is the source of truth

- Server-backed rules state—`CombatState` (`useCombat`, `useCombatArrows`), marked damage, named counters, `eot_buffs`, global `stack_order` (`SharedStackPanel`), offered triggers, `is_cycling`, copy-of chips, and `pending_prompt`—flows one way: `@cockatrice/sockatrice` → `@cockatrice/datatrice` Redux store → React selectors.
- Reconnecting players and spectators must see the exact same rules state as active players purely from `Event_GameStateChanged` / event replay. Do not rebuild or cache a parallel client-only copy of server-owned state.
- When a server lacks a Forge cardsfolder (`supportsCardEffectAutomation === false`), disable the Create Game "Automate card effects" toggle with an explanation rather than letting game creation fail silently.

### 2. Never branch on card names (and retire legacy helpers)

- New client rules features must read server-provided fields, capabilities, or general card attributes—never hardcode card names.
- A game with **Automate card effects** off automates **nothing**, from the server or the client. Any remaining client helper must stay gated on `automateCardEffects` so games with automation off play like stock Cockatrice.
- Legacy client code that predates Principle 10 and keys on card names (`ClientStackResolverContext`, Saga/enchantress/land-search tables, client mana fallbacks) is being migrated to general server layers. Delete a card's client logic as soon as the server covers its general shape (as `Read ahead` was dropped in #79 and hand `Cycle` was gated on server `is_cycling` in #84).

### 3. Advisory feedback, not modal roadblocks

- Surface server issues and refusals inline next to the control they belong to (e.g. `CombatBar`, `UndoResolveBanner` partial-resolve warning, non-blocking toasts), with a `force` action ("Declare anyway") whenever the server exposes one.
- Do not pop blocking modal error dialogs for rules warnings or refusals.
- Prompts always remain cancellable by the responder, caster, or judge (and time out server-side, since the desktop client ignores prompts), so a prompt can never soft-lock a table.

### 4. Target highlighting is on-demand only

- Legal targets (`useValidTargets` / `Command_QueryValidTargets`) highlight **only** while a player is actively aiming an arrow/target or hovering a spell on `SharedStackPanel`.
- Nothing lights up passively just because a spell is on the stack.

### 5. Non-blocking board layout

- Commander is designed for 3+ player pods (including the 3+ player focus/spotlight layout).
- Persistent status and action banners (`CommanderReturnBanner`, `HandSizeBanner`, `CombatBar`, `UndoResolveBanner`, `ServerPromptBanner`) sit in the docked bottom tray so they do not cover the battlefield.
- Interactive pickers and overlays (`ServerPromptDialog`, `FloatingPromptStack`, `CastManaDialog`, draggable `SharedStackPanel`) are non-modal floating panels shown only when needed (and responder-only for prompts), keeping manual board actions reachable underneath.
- Phase/step offers and prompts appear only when something relevant applies or the player has set a stop for that phase; stops never block the active player from advancing.

## Protocol & PR workflow

1. **Server first for protocol changes.** New `.proto` fields, commands, events, and notice types land in `DanFLewis/cockatrice-commander` first (reserving numbers in `cockatrice-plans/proto-numbers.md` and updating `docs/proto-registry.md`).
2. **Sync the protocol submodule.** Update `vendor/cockatrice` and regenerate bindings (`npm run -w @cockatrice/sockatrice proto:generate`) in a protocol-bump PR or the client slice PR, then wire changes through `@cockatrice/sockatrice` → `@cockatrice/datatrice` → `@cockatrice/webatrice`.
3. **One PR per slice.** Cut each branch directly from `origin/main` in its own worktree; no stacked branches.
4. **Update i18n and verify.** Any new user-facing strings go in component `*.i18n.json` files (regenerate `packages/webatrice/src/i18n-default.json` via `npm run -w @cockatrice/webatrice translate` and check with `npm run -w @cockatrice/webatrice i18n:check`). Run `typecheck`, `lint`, and tests for what the slice adds or changes.

## Checklist for a new webatrice rules slice

1. Does manual play still work unchanged, including when the new UI is open?
2. Does the feature stay completely inactive when **Automate card effects** is off?
3. Does all server-owned state come from Redux selectors populated by server snapshots/events (so reconnect and spectators stay in sync)?
4. Are server issues shown inline with the `force` option where offered, rather than as modal errors?
5. If highlighting targets, does it trigger only on aim and stack-hover?
6. Do persistent controls sit in the docked tray without covering the battlefield, and are pickers non-modal and cancellable?
7. Does any new code branch on a card name? If so, stop and put the general shape on the server instead.
8. If the server now covers a legacy client card-name helper, did this PR remove the old client branch?
9. Does it stay smooth on 150–800+ permanent Commander boards (memoized O(N) selectors, on-demand server
   queries only, and no stale client-side caches of server-owned state)?
