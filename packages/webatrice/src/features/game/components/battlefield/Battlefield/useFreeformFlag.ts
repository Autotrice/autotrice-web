import { useEffect, useRef } from 'react';
import { games } from '@autotrice/data';
import { useAppSelector } from '@app/store';
import { usePreference } from '@app/hooks';

import { useFreeformCommands } from '../../ui/GameBoardCell/useFreeformCommands';
import { useGameId } from '../../ui/GameIdContext';
import { useGameActionsLocked } from '../../ui/GameReadOnlyContext';
import { isFieldFreeform } from './freeformLayout';
import { useTurnControl } from '../../../hooks/useTurnControl';

/** Whether this player's battlefield is freeform, as the owner announced it. Everyone sees the same value. */
export function usePlayerFreeform(playerId: number | undefined): boolean {
  const gameId = useGameId();
  const announced = useAppSelector((state) =>
    gameId == null || playerId == null ? undefined : games.Selectors.getPlayerFreeform(state, gameId, playerId));
  return isFieldFreeform(announced);
}

/**
 * Keeps the server's flag for the local player in line with their "Freeform battlefield" preference (the
 * context-menu toggle and the settings page both write the preference). Sent when the preference changes or on
 * joining a game where it differs from the announced flag, and at most once per preference value, so a server
 * that does not know the command is asked once rather than on every event. Spectators and replays send nothing.
 */
export function useFreeformFlagSync(isSelf: boolean): void {
  const gameId = useGameId();
  const commands = useFreeformCommands(gameId);
  const readOnly = useGameActionsLocked();
  // The preference is the user's own: never announce it for the player whose turn they control.
  const { actingAsControlled } = useTurnControl(gameId);
  const preference = usePreference('battlefieldFreeform');
  const spectator = useAppSelector((state) =>
    gameId == null ? true : games.Selectors.getGame(state, gameId)?.spectator ?? true);
  const localPlayerId = useAppSelector((state) =>
    gameId == null ? undefined : games.Selectors.getGame(state, gameId)?.localPlayerId);
  const announced = useAppSelector((state) =>
    gameId == null || localPlayerId == null ? undefined : games.Selectors.getPlayerFreeform(state, gameId, localPlayerId));
  const lastSent = useRef<{ gameId: number; enabled: boolean } | undefined>(undefined);
  const active = isSelf && !spectator && !readOnly && !actingAsControlled && gameId != null && announced != null;

  useEffect(() => {
    if (!active || gameId == null || commands == null || announced === preference) {
      return;
    }
    if (lastSent.current?.gameId === gameId && lastSent.current.enabled === preference) {
      return;
    }
    lastSent.current = { gameId, enabled: preference };
    commands.setFreeformBattlefield(preference);
  }, [active, gameId, announced, preference, commands]);
}
