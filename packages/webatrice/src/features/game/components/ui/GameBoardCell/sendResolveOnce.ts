import type { WebClient } from '@autotrice/sockatrice';

import { isResolveLocked } from '../SharedStack/resolveLock';

type GameRequests = Pick<WebClient['request']['game'], 'resolveCard'>;

const RESOLVE_ALL = 0;

// Resolve requests the server has not answered yet, shared by every resolve control of a client.
const inFlight = new WeakMap<GameRequests, Set<string>>();

/**
 * Asks the server to resolve a stack card, unless the same request is still on its way: a grouped trigger keeps its
 * card id while its members resolve, so a double press would resolve two. A different count is a different request,
 * except that nothing is left to ask for once "resolve all" is on its way.
 *
 * Nothing is sent while Resolve is closed for a spell that just went onto the stack (resolveLock).
 *
 * The entry is dropped on success, refusal, timeout, disconnect and when the command could not be sent.
 */
export function sendResolveOnce(game: GameRequests, gameId: number, cardId: number, count?: number): void {
  if (isResolveLocked(gameId)) {
    return;
  }
  const pending = inFlight.get(game) ?? new Set<string>();
  inFlight.set(game, pending);
  const keyOf = (amount: number) => `${gameId}:${cardId}:${amount}`;
  const key = keyOf(count ?? 1);
  if (pending.has(key) || pending.has(keyOf(RESOLVE_ALL))) {
    return;
  }
  pending.add(key);
  const release = () => {
    pending.delete(key);
  };
  game.resolveCard(gameId, count == null ? { cardId } : { cardId, count }, { onSuccess: release, onError: release });
}
