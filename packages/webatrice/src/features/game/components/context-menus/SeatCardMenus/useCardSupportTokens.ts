import { useEffect, useState } from 'react';

import { games } from '@autotrice/data';
import { peekCardSupport, type CardSupport, type CardSupportToken, type QueryCardSupportArgs } from '@autotrice/sockatrice';
import { useAppSelector } from '@app/store';

import { supportsCardSupportQuery } from '../../CardPreviewPane/CardSupportBadge';
import { useGameId } from '../../ui/GameIdContext';
import { useCardSupportQuery, type QueryCardSupportFn } from '../../ui/GameBoardCell/useCardSupportCommands';

type Ask = (args: QueryCardSupportArgs) => Promise<CardSupport | null | undefined> | undefined;

export interface CardSupportInfo {
  tokens: readonly CardSupportToken[] | null;
  ignoreEffectCost: number | null;
}

const EMPTY_INFO: CardSupportInfo = { tokens: null, ignoreEffectCost: null };

async function resolveSupportInfo(name: string, ask: Ask): Promise<CardSupportInfo> {
  let support = await ask({ cardName: name });
  if (support && !support.tokens?.length && support.ignoreEffectCost == null && support.faceNames.length > 1) {
    support = await ask({ cardName: name, faceName: name });
  }
  return {
    tokens: support?.tokens?.length ? support.tokens : null,
    ignoreEffectCost: support?.ignoreEffectCost != null ? support.ignoreEffectCost : null,
  };
}

/**
 * Response_CardSupport.tokens for a card, null when there is no list (older server, replay, not loaded
 * yet, or the card makes none). A multi-face card needs the face asked for, as with abilities. By-name
 * answers are cached for the session, so the right-click menu and the "create all" shortcut share one.
 */
export async function resolveSupportTokens(name: string, ask: Ask): Promise<readonly CardSupportToken[] | null> {
  return (await resolveSupportInfo(name, ask)).tokens;
}

/** The tokens already known for `name` without a new query: undefined when none was asked yet. */
export function peekSupportTokens(name: string): Promise<readonly CardSupportToken[] | null> | undefined {
  if (!peekCardSupport({ cardName: name })) {
    return undefined;
  }
  return resolveSupportTokens(name, (args) => peekCardSupport(args)).catch(() => null);
}

/** Scoped to the `name` it was fetched for, so a stale verdict never serves another card. */
export function useCardSupportInfo(name: string | undefined): CardSupportInfo {
  const gameId = useGameId();
  const queryCardSupport: QueryCardSupportFn | null = useCardSupportQuery();
  const enabled = useAppSelector((state) => {
    const game = gameId != null ? games.Selectors.getGame(state, gameId) : undefined;
    return !!game && !game.replay && supportsCardSupportQuery(game.info?.rulesCapabilities);
  });
  const [loaded, setLoaded] = useState<{ name: string; info: CardSupportInfo } | null>(null);
  const active = enabled && !!queryCardSupport && gameId != null && !!name;

  useEffect(() => {
    if (!active || !queryCardSupport || gameId == null || !name) {
      return;
    }
    let live = true;
    void resolveSupportInfo(name, (args) => queryCardSupport(gameId, args))
      .catch(() => EMPTY_INFO)
      .then((info) => {
        if (live) {
          setLoaded({ name, info });
        }
      });
    return () => {
      live = false;
    };
  }, [active, queryCardSupport, gameId, name]);

  return active && loaded?.name === name ? loaded.info : EMPTY_INFO;
}

/** Scoped to the `name` it was fetched for, so a stale list never serves another card. */
export function useCardSupportTokens(name: string | undefined): readonly CardSupportToken[] | null {
  return useCardSupportInfo(name).tokens;
}
