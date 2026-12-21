import { ZoneName } from '@autotrice/sockatrice';
import { games, type Enriched } from '@autotrice/data';
import { useAppSelector } from '@app/store';

/**
 * A string that changes whenever the board may have given a permanent an ability or taken one away:
 * a permanent entering or leaving the battlefield, the card's own counters, P/T or annotation changing
 * (Saga lore counters), the stack changing (a chapter trigger or Animate resolving), a new resolve, the
 * lasting effects in force, and the turn and phase (until-end-of-turn grants). `useCardSupportAbilities`
 * refetches the card's live ability list (`Command_QueryCardSupport.card_id`) when it changes. Only the
 * card itself is read field by field, so the cost stays one pass over the table order on large boards.
 * Empty for a game the store does not hold.
 */
export function abilityBoardRevision(game: Enriched.GameEntry | undefined, cardId: number): string {
  if (!game) {
    return '';
  }
  let own = '';
  const table = Object.entries(game.players)
    .sort(([a], [b]) => Number(a) - Number(b))
    .map(([pid, player]) => {
      const zone = player.zones[ZoneName.TABLE];
      const card = zone?.byId[cardId];
      if (card) {
        const counters = card.counterList.map((c) => `${c.id}=${c.value}`).join('.');
        own = `${pid}[${counters}|${card.pt}|${card.annotation}|${card.faceDown ? 1 : 0}]`;
      }
      return zone && zone.order.length > 0 ? `${pid}:${zone.order.join(',')}` : '';
    })
    .filter(Boolean)
    .join(';');
  const stack = (game.stackOrder ?? []).map((ref) => `${ref.playerId}.${ref.cardId}`).join(',');
  const lastResolve = game.resolveHistory?.at(-1)?.id ?? '';
  const effects = (game.effects ?? []).join('\u0001');
  return [table, own, stack, lastResolve, effects, game.turnNumber ?? '', game.activePhase ?? ''].join('#');
}

/** The current `abilityBoardRevision` for one battlefield card; empty while `enabled` is false so nothing re-renders for it. */
export function useAbilityBoardRevision(
  gameId: number | undefined | null,
  cardId: number | undefined,
  enabled: boolean,
): string {
  return useAppSelector((state) => (
    enabled && gameId != null && cardId != null && Number.isFinite(cardId)
      ? abilityBoardRevision(games.Selectors.getGame(state, gameId), cardId)
      : ''
  ));
}
