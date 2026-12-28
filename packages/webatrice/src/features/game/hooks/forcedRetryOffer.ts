import type { Store } from '@reduxjs/toolkit';
import { games, type Enriched } from '@autotrice/data';
import type { RootState } from '@app/store';

/**
 * The step a refused command belongs to: turn, active player, phase and damage step. Once it changes, the command
 * can no longer be forced safely. The combat bar's "Declare anyway" and the phase bar's "Continue anyway" share it.
 */
export function forcedRetryStep(game: Enriched.GameEntry | undefined): string {
  return `${game?.turnNumber ?? ''}:${game?.activePlayerId ?? ''}:${game?.activePhase ?? ''}:${game?.combat?.damageStep ?? ''}`;
}

/**
 * What an offer was made for. Besides the step, it is over when the attacks change, a resolve happens or is undone,
 * another refusal comes in, the user acts as another player, or the server sends the game again: a reconnect replaces
 * `info`, and every full snapshot replaces `seatOrder`. A game that was left has nothing.
 */
function basisOf(state: RootState, gameId: number): readonly unknown[] | null {
  const game = games.Selectors.getGame(state, gameId);
  return game
    ? [
      forcedRetryStep(game), game.combat, game.resolveHistory, game.combatRefusal, game.localPlayerId, game.info,
      game.seatOrder,
    ]
    : null;
}

const openOffers = new Map<number, () => void>();
const commandsSent = new Map<number, number>();

/**
 * Call when a pass or a phase change is sent: until its answer arrives the store still shows the old turn, so the
 * game's open offer ends right away. The returned function tells whether it is still the game's newest such command;
 * the refusal of an older one must not be offered, because the newer one may already have moved the game on.
 */
export function endForcedRetryOnSend(gameId: number): () => boolean {
  openOffers.get(gameId)?.();
  const sent = (commandsSent.get(gameId) ?? 0) + 1;
  commandsSent.set(gameId, sent);
  return () => commandsSent.get(gameId) === sent;
}

/**
 * Offers to send a refused command again with `force`. @p show draws the offer and gets the function its button calls.
 * The offer closes, and its button does nothing, once what it was made for is over (see basisOf), it was used, a new
 * pass or phase change is sent (see endForcedRetryOnSend), or the same game gets a newer offer.
 */
export function offerForcedRetry(
  store: Pick<Store<RootState>, 'getState' | 'subscribe'>,
  gameId: number,
  retry: () => void,
  show: (accept: () => void) => { close: () => void },
): void {
  openOffers.get(gameId)?.();
  const basis = basisOf(store.getState(), gameId);
  const isOver = () => {
    const now = basisOf(store.getState(), gameId);
    return !basis || !now || now.some((value, index) => value !== basis[index]);
  };
  let open = true;
  const end = () => {
    if (!open) {
      return;
    }
    open = false;
    unsubscribe();
    openOffers.delete(gameId);
    shown.close();
  };
  const shown = show(() => {
    const usable = open && !isOver();
    end();
    if (usable) {
      retry();
    }
  });
  const unsubscribe = store.subscribe(() => {
    if (isOver()) {
      end();
    }
  });
  openOffers.set(gameId, end);
}
