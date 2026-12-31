import { useSyncExternalStore } from 'react';
import type { Middleware } from '@reduxjs/toolkit';
import { games } from '@autotrice/data';
import { Event_GameLogNotice_NoticeType } from '@autotrice/sockatrice/generated';

import type { RootState } from '@app/store';

import { gameIdOf, stackCards } from '../../stackFx/StackFxLayer';

/** How long Resolve stays closed after a spell or ability goes onto the stack, so the others see it first. */
export const RESOLVE_LOCK_MS = 1000;

/** The look of a Resolve button while Resolve is closed; its size stays the same. */
export const RESOLVE_LOCKED_CLASS = 'aria-disabled:cursor-not-allowed aria-disabled:opacity-50';

interface ResolveLock {
  /** The stack object that closed Resolve, as `playerId:cardId`. */
  key: string;
  timer: ReturnType<typeof setTimeout>;
}

const locks = new Map<number, ResolveLock>();
const listeners = new Set<() => void>();

function notify(): void {
  listeners.forEach((listener) => listener());
}

function unlock(gameId: number): void {
  const lock = locks.get(gameId);
  if (lock) {
    clearTimeout(lock.timer);
    locks.delete(gameId);
    notify();
  }
}

function lock(gameId: number, key: string): void {
  clearTimeout(locks.get(gameId)?.timer);
  locks.set(gameId, { key, timer: setTimeout(() => unlock(gameId), RESOLVE_LOCK_MS) });
  notify();
}

/** True while Resolve is closed for the game. Every way to resolve a stack object asks this before it acts. */
export function isResolveLocked(gameId: number | null | undefined): boolean {
  return gameId != null && locks.has(gameId);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useIsResolveLocked(gameId: number | undefined): boolean {
  return useSyncExternalStore(subscribe, () => isResolveLocked(gameId), () => false);
}

/** Whether anybody besides the stack object's controller is still playing, so there is someone to wait for. */
function othersPlay(state: RootState, gameId: number, key: string): boolean {
  const controller = Number(key.split(':')[0]);
  return games.Selectors.getSeatedPlayers(state, gameId)
    .some(({ properties }) => properties.playerId !== controller && !properties.conceded);
}

/**
 * A resync (a game state event with the full player list) rebuilds the board, and an undo puts back a spell
 * everybody has already seen.
 */
function reopensResolve(action: unknown): boolean {
  return (games.Actions.gameStateChanged.match(action) && action.payload.data.playerList.length > 0)
    || (games.Actions.gameLogNotice.match(action)
      && action.payload.noticeType === Event_GameLogNotice_NoticeType.RESOLVE_UNDONE);
}

/**
 * Closes Resolve for a moment when a new object goes on top of the stack (whoever put it there), and opens it again
 * early when that object leaves. A stack that only shrinks never closes it.
 */
export const resolveLockMiddleware: Middleware = (api) => (next) => (action) => {
  const gameId = gameIdOf(action);
  if (gameId == null) {
    return next(action);
  }
  const before = api.getState() as RootState;
  const result = next(action);
  const after = api.getState() as RootState;
  if (reopensResolve(action)) {
    unlock(gameId);
    return result;
  }
  const playersBefore = games.Selectors.getPlayers(before, gameId);
  if (playersBefore === games.Selectors.getPlayers(after, gameId)) {
    return result;
  }
  const was = stackCards(before, gameId);
  const now = stackCards(after, gameId);
  const arrived = playersBefore && [...now].find((key) => !was.has(key));
  const held = locks.get(gameId);
  if (arrived && othersPlay(after, gameId, arrived)) {
    lock(gameId, arrived);
  } else if (held && !now.has(held.key)) {
    unlock(gameId);
  }
  return result;
};
