import { ZoneName } from '@autotrice/sockatrice';
import { games, type Enriched } from '@autotrice/data';
import { useAppSelector } from '@app/store';

/**
 * A string that changes whenever the board may have given a permanent an ability or taken one away:
 * a permanent entering or leaving the battlefield, the card's own counters, P/T or annotation changing
 * (Saga lore counters), an Equipment or Aura being attached to it or moved off it, the stack changing
 * (a chapter trigger or Animate resolving), a new resolve, the lasting effects in force, and the turn
 * and phase (until-end-of-turn grants). `useCardSupportAbilities`
 * refetches the card's live ability list (`Command_QueryCardSupport.card_id`) when it changes. The cost
 * stays linear in the battlefield size: one pass over the table order, one over its attach fields.
 * Empty for a game the store does not hold.
 */
export function abilityBoardRevision(game: Enriched.GameEntry | undefined, cardId: number): string {
  if (!game) {
    return '';
  }
  const players = Object.entries(game.players).sort(([a], [b]) => Number(a) - Number(b));
  let own = '';
  let ownerId: number | undefined;
  const table = players
    .map(([pid, player]) => {
      const zone = player.zones[ZoneName.TABLE];
      const card = zone?.byId[cardId];
      if (card) {
        ownerId = Number(pid);
        const counters = card.counterList.map((c) => `${c.id}=${c.value}`).join('.');
        own = `${pid}[${counters}|${card.pt}|${card.annotation}|${card.faceDown ? 1 : 0}]`;
      }
      return zone && zone.order.length > 0 ? `${pid}:${zone.order.join(',')}` : '';
    })
    .filter(Boolean)
    .join(';');
  // Equipment and Auras attached to the card: attaching one that grants an ability changes nothing above.
  const attached: string[] = [];
  if (ownerId !== undefined) {
    for (const [pid, player] of players) {
      const zone = player.zones[ZoneName.TABLE];
      if (!zone) {
        continue;
      }
      for (const id of zone.order) {
        const other = zone.byId[id];
        if (other && other.attachCardId === cardId && other.attachPlayerId === ownerId
          && other.attachZone === ZoneName.TABLE) {
          attached.push(`${pid}.${id}`);
        }
      }
    }
  }
  const stack = (game.stackOrder ?? []).map((ref) => `${ref.playerId}.${ref.cardId}`).join(',');
  const lastResolve = game.resolveHistory?.at(-1)?.id ?? '';
  const effects = (game.effects ?? []).join('\u0001');
  return [table, own, attached.join(','), stack, lastResolve, effects, game.turnNumber ?? '', game.activePhase ?? ''].join('#');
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
