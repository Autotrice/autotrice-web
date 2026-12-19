import { useEffect, useState } from 'react';

import type { CardAbility, QueryCardSupportArgs } from '@cockatrice/sockatrice';

import { useCardSupportQuery } from '../../ui/GameBoardCell/useCardSupportCommands';

/**
 * The abilities the server lists for one activation zone. `zone` is absent only from an
 * older server's answer, which means the battlefield (`"table"`).
 */
export function abilitiesForZone(abilities: readonly CardAbility[], zone: string): CardAbility[] {
  return abilities.filter((a) => (a.zone ?? 'table') === zone);
}

interface ListedAbilities {
  name: string;
  cardId: number | undefined;
  boardRevision: string | number | undefined;
  abilities: CardAbility[];
}

/**
 * Fetches `Response_CardSupport.abilities` for a card (falling back to `faceName` for multi-face cards)
 * and keeps the list scoped to the queried `name`, `cardId`, and `boardRevision`. Returns `null` while
 * inactive or not yet resolved.
 */
export function useCardSupportAbilities(
  gameId: number | undefined,
  enabled: boolean,
  name: string,
  cardId?: number,
  boardRevision?: string | number,
): readonly CardAbility[] | null {
  const queryCardSupport = useCardSupportQuery();
  const [listed, setListed] = useState<ListedAbilities | null>(null);

  const active = enabled && !!queryCardSupport && gameId != null && name !== '';

  useEffect(() => {
    if (!active || !queryCardSupport || gameId == null) {
      return;
    }
    let live = true;
    const baseArgs: QueryCardSupportArgs = cardId !== undefined ? { cardName: name, cardId } : { cardName: name };
    void (async () => {
      let support = await queryCardSupport(gameId, baseArgs);
      // A multi-face card needs the face; the zone entry name is the face showing.
      if (support && support.abilities.length === 0 && support.faceNames.length > 1) {
        support = await queryCardSupport(gameId, { ...baseArgs, faceName: name });
      }
      if (live) {
        setListed({ name, cardId, boardRevision, abilities: support?.abilities ?? [] });
      }
    })();
    return () => {
      live = false;
    };
  }, [active, queryCardSupport, gameId, name, cardId, boardRevision]);

  if (
    !active ||
    !listed ||
    listed.name !== name ||
    listed.cardId !== cardId ||
    listed.boardRevision !== boardRevision
  ) {
    return null;
  }
  return listed.abilities;
}
