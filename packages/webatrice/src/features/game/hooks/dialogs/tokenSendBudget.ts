import { useSyncExternalStore } from 'react';

/**
 * The most tokens one submission may create, for both the create-token dialog and the Repeat token prompt.
 * Command_CreateToken has no count field, so each token is its own command, and CREATE_TOKEN counts toward the
 * server's flood limit (security/max_command_count_per_interval = 20 per 10 s: servatrice.cpp,
 * Server_ProtocolHandler::processGameCommandContainer). Cap at that limit, so a bigger count is refused here
 * with a message instead of the server dropping the rest and locking the player out (#645).
 */
export const MAX_TOKEN_COUNT = 20;

/**
 * The server's flood window (security/command_counting_interval, 10 s by default). Every createToken is its own
 * command and counts toward the flood limit of 20 per window, so all token paths (the create-token dialog, Repeat
 * token and Create all related) share one sliding budget of MAX_TOKEN_COUNT sends per window. When it runs out,
 * the UI waits instead of sending commands the server would drop (#645).
 */
export const TOKEN_SEND_WINDOW_MS = 10_000;

let sends: number[] = [];
let timer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();

function prune(now: number): void {
  if (sends.length > 0 && now - sends[0] >= TOKEN_SEND_WINDOW_MS) {
    sends = sends.filter((at) => now - at < TOKEN_SEND_WINDOW_MS);
  }
}

function notify(): void {
  listeners.forEach((listener) => listener());
}

/** Wakes subscribers when the oldest send leaves the window, so a disabled control comes back on its own. */
function scheduleRefill(now: number): void {
  if (timer !== undefined) {
    clearTimeout(timer);
    timer = undefined;
  }
  if (sends.length === 0) {
    return;
  }
  timer = setTimeout(() => {
    timer = undefined;
    const at = Date.now();
    prune(at);
    notify();
    scheduleRefill(at);
  }, Math.max(0, sends[0] + TOKEN_SEND_WINDOW_MS - now));
}

/** How many createToken commands may be sent right now. */
export function tokenBudgetRemaining(now = Date.now()): number {
  prune(now);
  return Math.max(0, MAX_TOKEN_COUNT - sends.length);
}

/** Spends up to @p count sends and returns how many were granted: send exactly that many. */
export function takeTokenBudget(count: number, now = Date.now()): number {
  const wanted = Number.isFinite(count) ? Math.trunc(count) : 0;
  const granted = Math.max(0, Math.min(wanted, tokenBudgetRemaining(now)));
  if (granted === 0) {
    return 0;
  }
  for (let i = 0; i < granted; i++) {
    sends.push(now);
  }
  scheduleRefill(now);
  notify();
  return granted;
}

/** Calls @p listener whenever the budget changes: a send is spent or the window frees one. */
export function subscribeTokenBudget(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The live remaining budget, re-rendering as sends are spent and as the window frees them. */
export function useTokenBudgetRemaining(): number {
  return useSyncExternalStore(subscribeTokenBudget, () => tokenBudgetRemaining());
}

/** Test hook: forget every send. */
export function resetTokenBudget(): void {
  sends = [];
  if (timer !== undefined) {
    clearTimeout(timer);
    timer = undefined;
  }
  notify();
}
