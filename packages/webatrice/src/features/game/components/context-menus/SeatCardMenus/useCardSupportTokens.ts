import { useEffect, useState } from 'react';

import { games } from '@cockatrice/datatrice';
import { peekCardSupport, type CardSupport, type CardSupportToken, type QueryCardSupportArgs } from '@cockatrice/sockatrice';
import { useAppSelector } from '@app/store';

import { supportsCardSupportQuery } from '../../CardPreviewPane/CardSupportBadge';
import { useGameId } from '../../ui/GameIdContext';
import { useCardSupportQuery, type QueryCardSupportFn } from '../../ui/GameBoardCell/useCardSupportCommands';

type Ask = (args: QueryCardSupportArgs) => Promise<CardSupport | null | undefined> | undefined;

/**
 * Response_CardSupport.tokens for a card, null when there is no list (older server, replay, not loaded
 * yet, or the card makes none). A multi-face card needs the face asked for, as with abilities. By-name
 * answers are cached for the session, so the right-click menu and the "create all" shortcut share one.
 */
export async function resolveSupportTokens(name: string, ask: Ask): Promise<readonly CardSupportToken[] | null> {
  let support = await ask({ cardName: name });
  if (support && !support.tokens?.length && support.faceNames.length > 1) {
    support = await ask({ cardName: name, faceName: name });
  }
  return support?.tokens?.length ? support.tokens : null;
}

/** The tokens already known for `name` without a new query: undefined when none was asked yet. */
export function peekSupportTokens(name: string): Promise<readonly CardSupportToken[] | null> | undefined {
  if (!peekCardSupport({ cardName: name })) {
    return undefined;
  }
  return resolveSupportTokens(name, (args) => peekCardSupport(args)).catch(() => null);
}

/** Scoped to the `name` it was fetched for, so a stale list never serves another card. */
export function useCardSupportTokens(name: string | undefined): readonly CardSupportToken[] | null {
  const gameId = useGameId();
  const queryCardSupport: QueryCardSupportFn | null = useCardSupportQuery();
  const enabled = useAppSelector((state) => {
    const game = gameId != null ? games.Selectors.getGame(state, gameId) : undefined;
    return !!game && !game.replay && supportsCardSupportQuery(game.info?.rulesCapabilities);
  });
  const [listed, setListed] = useState<{ name: string; tokens: readonly CardSupportToken[] | null } | null>(null);
  const active = enabled && !!queryCardSupport && gameId != null && !!name;

  useEffect(() => {
    if (!active || !queryCardSupport || gameId == null || !name) {
      return;
    }
    let live = true;
    void resolveSupportTokens(name, (args) => queryCardSupport(gameId, args))
      .catch(() => null)
      .then((tokens) => {
        if (live) {
          setListed({ name, tokens });
        }
      });
    return () => {
      live = false;
    };
  }, [active, queryCardSupport, gameId, name]);

  return active && listed?.name === name ? listed.tokens : null;
}
