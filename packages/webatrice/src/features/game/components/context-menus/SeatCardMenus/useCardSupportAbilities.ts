import { useEffect, useRef, useState } from 'react';

import type { CardAbility, QueryCardSupportArgs } from '@autotrice/sockatrice';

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

/** How long a board change waits before the card's live ability list is asked again, so a burst of changes sends one query. */
export const ABILITY_REFETCH_DEBOUNCE_MS = 150;

export interface CardSupportAbilitiesOptions {
  /**
   * On a `boardRevision` change, keep returning the last list for the same card until the new answer
   * arrives (stale-while-revalidate), so buttons and menu entries do not flicker on every phase or token.
   * Off by default: the list clears at once, as cycling a granted ability whose source left needs.
   */
  keepStale?: boolean;
}

/**
 * Fetches `Response_CardSupport.abilities` for a card (falling back to `faceName` for multi-face cards)
 * and keeps the list scoped to the queried `name`, `cardId`, and `boardRevision`. Returns `null` while
 * inactive or not yet resolved. A refetch for the same card after a `boardRevision` change waits
 * `ABILITY_REFETCH_DEBOUNCE_MS`; the first query for a card goes at once.
 */
export function useCardSupportAbilities(
  gameId: number | undefined,
  enabled: boolean,
  name: string,
  cardId?: number,
  boardRevision?: string | number,
  { keepStale = false }: CardSupportAbilitiesOptions = {},
): readonly CardAbility[] | null {
  const queryCardSupport = useCardSupportQuery();
  const [listed, setListed] = useState<ListedAbilities | null>(null);
  // The card (name and id) the last query was for; a revision change for the same card is debounced.
  const lastCardRef = useRef<string | null>(null);

  const active = enabled && !!queryCardSupport && gameId != null && name !== '';

  useEffect(() => {
    if (!active || !queryCardSupport || gameId == null) {
      lastCardRef.current = null;
      return;
    }
    let live = true;
    const cardKey = `${name}\u0000${cardId ?? ''}`;
    const revalidate = cardId !== undefined && lastCardRef.current === cardKey;
    lastCardRef.current = cardKey;
    const baseArgs: QueryCardSupportArgs = cardId !== undefined ? { cardName: name, cardId } : { cardName: name };
    const run = async () => {
      let support = await queryCardSupport(gameId, baseArgs);
      // A multi-face card needs the face; the zone entry name is the face showing.
      if (live && support && support.abilities.length === 0 && support.faceNames.length > 1) {
        support = await queryCardSupport(gameId, { ...baseArgs, faceName: name });
      }
      if (live) {
        setListed({ name, cardId, boardRevision, abilities: support?.abilities ?? [] });
      }
    };
    let timer: ReturnType<typeof setTimeout> | undefined;
    if (revalidate) {
      timer = setTimeout(() => {
        void run();
      }, ABILITY_REFETCH_DEBOUNCE_MS);
    } else {
      void run();
    }
    return () => {
      live = false;
      if (timer !== undefined) {
        clearTimeout(timer);
      }
    };
  }, [active, queryCardSupport, gameId, name, cardId, boardRevision]);

  if (!active || !listed || listed.name !== name || listed.cardId !== cardId) {
    return null;
  }
  if (listed.boardRevision !== boardRevision && !keepStale) {
    return null;
  }
  return listed.abilities;
}
