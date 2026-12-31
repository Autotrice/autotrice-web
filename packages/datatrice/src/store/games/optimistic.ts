
type RollbackFn = () => void;

const pendingOps = new Map<string, RollbackFn>();

/** Register an optimistic op and its rollback closure. Overwrites any
 *  existing entry for the same key — the newer intent replaces the
 *  older one (matches the behavior of clicking twice rapidly). */
export function beginOptimistic(key: string, rollback: RollbackFn): void {
  pendingOps.set(key, rollback);
}

/** Non-mutating check — returns true if a pending op exists for the
 *  key. Used by the listener middleware to decide whether to skip the
 *  reducer dispatch on the server-side echo. */
export function isOptimisticPending(key: string): boolean {
  return pendingOps.has(key);
}

/** Remove the entry without invoking the rollback. Called by the
 *  listener middleware when the server-side echo confirms the change —
 *  the optimistic state is now the authoritative state, so the
 *  bookkeeping entry is no longer needed. */
export function consumeOptimistic(key: string): boolean {
  return pendingOps.delete(key);
}

/** Roll back and remove. Called from the wire layer's `onError`
 *  callback when the server rejects the command. */
export function rollbackOptimistic(key: string): void {
  const rollback = pendingOps.get(key);
  if (rollback) {
    rollback();
    pendingOps.delete(key);
  }
}

/** Key prefix shared by every op in one game, so a game's entries can be
 *  dropped together when the game ends (see clearOptimisticForGame). */
function gamePrefix(gameId: number): string {
  return `game:${gameId}:`;
}

/** Drops every pending op of one game without rolling it back. Called when
 *  the game leaves the store (gameLeft / gameClosed / kicked): the board the
 *  rollbacks would patch is gone, and a stale entry would make a later
 *  server move with the same key look like an echo of this client's own. */
export function clearOptimisticForGame(gameId: number): void {
  const prefix = gamePrefix(gameId);
  for (const key of [...pendingOps.keys()]) {
    if (key.startsWith(prefix)) {
      pendingOps.delete(key);
    }
  }
}

/** Drops every pending op without rolling it back. Called when the session
 *  ends (disconnect / clearStore): no echo will ever arrive for them. */
export function clearAllOptimistic(): void {
  pendingOps.clear();
}

/** Key builder for card-move ops. Keyed by (game, source-player, card id)
 *  because the wire path always addresses the card by its original
 *  location, and the server's Event_MoveCard broadcast carries the
 *  same identifiers — matching both sides. The game id keeps two open
 *  games with the same (player, card) ids apart. */
export function moveOpKey(gameId: number, sourcePlayerId: number, cardId: number): string {
  return `${gamePrefix(gameId)}move:${sourcePlayerId}:${cardId}`;
}

/** Key builder for card-attribute ops (tap, doesntUntap, etc.). The
 *  attribute name is part of the key so simultaneous ops on different
 *  attributes of the same card don't overwrite each other. */
export function attrOpKey(gameId: number, playerId: number, cardId: number, attribute: string | number): string {
  return `${gamePrefix(gameId)}attr:${playerId}:${cardId}:${attribute}`;
}
