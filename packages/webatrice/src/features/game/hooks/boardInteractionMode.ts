import { useSyncExternalStore } from 'react';
import {
  getArmedDefender,
  getBlockPick,
  type ArmedDefender,
  type BlockPick,
} from './combatPickStore';

/**
 * The one answer to "what does a board click mean right now". Replaces the separate precedence
 * guards that usePendingTarget, useCombatPick and useSeatDnd each carried. Nothing here is modal: a
 * mode only decides which handler claims a click or press; plain play (tap, drag, menus) always works.
 *
 * Precedence: targeting (an arrow or attach pick in flight) > prompt (a server prompt is open) >
 * declaring-attackers (a defender is armed) > declaring-blockers (an attacker is picked) > idle.
 * A drag never cancels a pending arrow or target pick.
 */
export type BoardMode =
  | { kind: 'idle' }
  | { kind: 'targeting'; pending: 'arrow' | 'attach' }
  | { kind: 'declaring-attackers'; armed: ArmedDefender }
  | { kind: 'declaring-blockers'; picked: BlockPick }
  | { kind: 'prompt' };

export interface BoardModeInputs {
  targeting?: 'arrow' | 'attach' | null;
  prompt?: boolean;
  armed?: ArmedDefender | null;
  blockPick?: BlockPick | null;
}

export function deriveBoardMode({ targeting, prompt, armed, blockPick }: BoardModeInputs): BoardMode {
  if (targeting) {
    return { kind: 'targeting', pending: targeting };
  }
  if (prompt) {
    return { kind: 'prompt' };
  }
  if (armed) {
    return { kind: 'declaring-attackers', armed };
  }
  if (blockPick) {
    return { kind: 'declaring-blockers', picked: blockPick };
  }
  return { kind: 'idle' };
}

const targetingByGame = new Map<number, 'arrow' | 'attach'>();
const promptByGame = new Set<number>();
const modeListeners = new Set<() => void>();

function notifyBoardModeListeners(): void {
  for (const listener of modeListeners) {
    listener();
  }
}

export function subscribeBoardMode(listener: () => void): () => void {
  modeListeners.add(listener);
  return () => {
    modeListeners.delete(listener);
  };
}

export function setTargetingMode(gameId: number | undefined, pending: 'arrow' | 'attach' | null): void {
  if (gameId == null || (targetingByGame.get(gameId) ?? null) === pending) {
    return;
  }
  if (pending) {
    targetingByGame.set(gameId, pending);
  } else {
    targetingByGame.delete(gameId);
  }
  notifyBoardModeListeners();
}

export function setPromptMode(gameId: number | undefined, open: boolean): void {
  if (gameId == null || promptByGame.has(gameId) === open) {
    return;
  }
  if (open) {
    promptByGame.add(gameId);
  } else {
    promptByGame.delete(gameId);
  }
  notifyBoardModeListeners();
}

/**
 * True while an arrow target pick is active for the game. Actions that put spells or abilities
 * onto the stack, play lands, or prematurely resolve the stack are locked until targeting ends.
 */
export function isTargetingStackLocked(gameId: number | undefined): boolean {
  return gameId != null && targetingByGame.get(gameId) === 'arrow';
}

export function useIsTargetingStackLocked(gameId: number | undefined): boolean {
  return useSyncExternalStore(
    subscribeBoardMode,
    () => isTargetingStackLocked(gameId),
    () => false,
  );
}

export function getBoardMode(gameId: number | undefined): BoardMode {
  if (gameId == null) {
    return { kind: 'idle' };
  }
  return deriveBoardMode({
    targeting: targetingByGame.get(gameId) ?? null,
    prompt: promptByGame.has(gameId),
    armed: getArmedDefender(gameId),
    blockPick: getBlockPick(gameId),
  });
}

/**
 * Whether a press on a battlefield card must be left to the active mode instead of starting a
 * drag / selection / click-to-play: an arrow pick, or a combat pick on the local player's own cards.
 */
export function modeClaimsCardPress(mode: BoardMode, cardOwnerId: number): boolean {
  switch (mode.kind) {
    case 'targeting':
      return mode.pending === 'arrow';
    case 'declaring-attackers':
      return mode.armed.owner === cardOwnerId;
    case 'declaring-blockers':
      return mode.picked.owner === cardOwnerId;
    default:
      return false;
  }
}
