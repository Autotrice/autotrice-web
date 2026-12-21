import type { Enriched } from '@autotrice/data';
import { ZoneName, type DumpZoneOnError } from '@autotrice/sockatrice';

type DumpZone = (
  gameId: number,
  params: { playerId: number; zoneName: string; numberCards: number; isReversed: boolean },
  onError?: DumpZoneOnError,
) => void;

/**
 * Library views address cards by deck position, so a move aimed at a card the view no longer shows at that
 * position would take a different card. True when any picked card is missing from the open view or sits there
 * under another name.
 */
export function isStaleLibraryPick(
  zone: Pick<Enriched.ZoneEntry, 'revealedCards'> | undefined,
  picks: readonly { id: string | number; name?: string }[],
): boolean {
  const revealed = zone?.revealedCards;
  if (!revealed) {
    return false;
  }
  return picks.some((pick) => {
    const shown = revealed.find((card) => card.id === Number(pick.id));
    return shown === undefined || (pick.name !== undefined && pick.name !== '' && shown.name !== pick.name);
  });
}

/** Re-request the view the player has open so it shows the library as it is now. */
export function refreshLibraryView(
  dumpZone: DumpZone,
  gameId: number,
  playerId: number,
  zone: Pick<Enriched.ZoneEntry, 'revealedCards' | 'revealedIsReversed' | 'cardCount'> | undefined,
  onError?: DumpZoneOnError,
): void {
  const shown = zone?.revealedCards?.length ?? 0;
  const params = {
    playerId,
    zoneName: ZoneName.DECK,
    numberCards: shown === 0 || shown >= (zone?.cardCount ?? 0) ? -1 : shown,
    isReversed: zone?.revealedIsReversed ?? false,
  };
  if (onError) {
    dumpZone(gameId, params, onError);
  } else {
    dumpZone(gameId, params);
  }
}
