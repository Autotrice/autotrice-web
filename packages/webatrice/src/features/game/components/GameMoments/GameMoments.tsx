import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Middleware } from '@reduxjs/toolkit';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { games } from '@cockatrice/datatrice';

import { useAnimationPreference } from '@app/hooks';
import { useAppSelector, type RootState } from '@app/store';

import { seatsEnter } from '../../../../services/motion/screenMotion';
import { useJustRewound } from '../ui/ReplayRewindContext';
import { gameOutcome, type GameOutcome } from './gameOutcome';

const SPLASH_MS = 2600;

export function selectOutcome(state: RootState, gameId: number, justEnded = false): GameOutcome {
  const game = games.Selectors.getGame(state, gameId);
  if (!game || (!game.started && !justEnded) || game.spectator) {
    return 'playing';
  }
  const seats = Object.values(game.players ?? {}).map((player) => ({
    playerId: player.properties.playerId,
    conceded: player.properties.conceded,
    spectator: player.properties.spectator,
  }));
  return gameOutcome(game.localPlayerId, seats);
}

type Decided = Exclude<GameOutcome, 'playing'>;

let activeGameId: number | null = null;
/** When the shown game last ended: a two-player game ends before the last concession arrives. */
let endedAt: { gameId: number; at: number } | null = null;
const ENDED_GRACE_MS = 3000;
const listeners = new Set<(gameId: number, outcome: Decided) => void>();

/** The game whose moments play, or null for none (the setting is off, or the game is not shown). */
export function setMomentsGame(gameId: number | null): void {
  activeGameId = gameId;
}

function gameIdOf(action: unknown): number | undefined {
  const payload = (action as { payload?: { gameId?: unknown } }).payload;
  return typeof payload?.gameId === 'number' ? payload.gameId : undefined;
}

/**
 * Reports the action that decides the shown game for the local player. The server ends a game
 * (it returns to the lobby) just before it sends the concession that ended it, so a concession
 * that arrives within a few seconds of the end still counts.
 */
export const gameMomentsMiddleware: Middleware = (api) => (next) => (action) => {
  const gameId = activeGameId;
  if (gameId == null || gameIdOf(action) !== gameId) {
    return next(action);
  }
  const previous = api.getState() as RootState;
  const wasStarted = games.Selectors.getGame(previous, gameId)?.started ?? false;
  const result = next(action);
  const current = api.getState() as RootState;
  if (wasStarted && !games.Selectors.getGame(current, gameId)?.started) {
    endedAt = { gameId, at: Date.now() };
  }
  const justEnded = endedAt?.gameId === gameId && Date.now() - endedAt.at < ENDED_GRACE_MS;
  const before = selectOutcome(previous, gameId, justEnded);
  const after = selectOutcome(current, gameId, justEnded);
  if (after !== 'playing' && after !== before) {
    listeners.forEach((listener) => listener(gameId, after));
  }
  return result;
};

/**
 * The big moments of a game: the seats sweep onto the table when it starts, and a Victory or
 * Defeat splash plays when it is decided. Lives above the lobby and the board, since the game
 * switches between them at exactly these moments. Only a change seen while watching plays.
 */
export default function GameMoments({ gameId }: { gameId: number | undefined }) {
  const { t } = useTranslation();
  const animate = useAnimationPreference('screenAnimation');
  const rewinding = useJustRewound();
  const enabled = animate && !rewinding && gameId != null;
  const started = useAppSelector((state) => (gameId == null ? false : games.Selectors.getGame(state, gameId)?.started ?? false));
  const wasStarted = useRef<boolean | null>(null);
  const [splash, setSplash] = useState<Decided | null>(null);

  useEffect(() => {
    if (!enabled) {
      return undefined;
    }
    setMomentsGame(gameId);
    const listener = (decidedGameId: number, outcome: Decided) => decidedGameId === gameId && setSplash(outcome);
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
      setMomentsGame(null);
    };
  }, [enabled, gameId]);

  useLayoutEffect(() => {
    const before = wasStarted.current;
    wasStarted.current = started;
    if (before === false && started && enabled) {
      // The board replaces the lobby on this render; sweep its seats in once they are drawn.
      requestAnimationFrame(() => requestAnimationFrame(() => seatsEnter([...document.querySelectorAll('[data-player-seat]')])));
    }
  }, [started, enabled]);

  useEffect(() => {
    if (!splash) {
      return undefined;
    }
    const timer = setTimeout(() => setSplash(null), SPLASH_MS);
    return () => clearTimeout(timer);
  }, [splash]);

  if (!splash) {
    return null;
  }
  const won = splash === 'won';
  return createPortal(
    <div
      role="status"
      data-testid="game-outcome"
      data-outcome={splash}
      className="fixed inset-0 z-[1200] flex items-center justify-center pointer-events-none"
    >
      <div
        className="absolute inset-0"
        style={{
          background: won
            ? 'radial-gradient(ellipse at center, rgb(251 191 36 / 0.28), transparent 65%)'
            : 'radial-gradient(ellipse at center, rgb(15 23 42 / 0.55), transparent 70%)',
          animation: `game-outcome-backdrop ${SPLASH_MS}ms ease-out both`,
        }}
      />
      <div
        className="relative text-center"
        style={{ animation: `game-outcome-${splash} ${SPLASH_MS}ms cubic-bezier(0.2, 0.8, 0.3, 1) both` }}
      >
        <div
          className="font-modern font-bold tracking-[0.18em] uppercase"
          style={{
            fontSize: 'clamp(2.5rem, 8vw, 5.5rem)',
            color: won ? 'rgb(253 224 71)' : 'rgb(148 163 184)',
            textShadow: won
              ? '0 0 24px rgb(251 191 36 / 0.8), 0 0 60px rgb(251 191 36 / 0.45)'
              : '0 0 24px rgb(15 23 42 / 0.9)',
          }}
        >
          {t(won ? 'GameMoments.won' : 'GameMoments.lost')}
        </div>
        <div className="mt-2 text-sm text-text-secondary">{t(won ? 'GameMoments.wonDetail' : 'GameMoments.lostDetail')}</div>
      </div>
    </div>,
    document.body,
  );
}
