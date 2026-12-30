import { useMemo } from 'react';
import { lruMemoize } from '@reduxjs/toolkit';
import { shallowEqual } from 'react-redux';

import { GameEntry, games } from '@autotrice/data';
import { PREFERENCE_DEFAULTS } from '@app/types';

import { computeCanAct } from './useGameAccess';

export type BoardLayoutMode = 'focus' | 'grid';

const LAYOUT_MODE_STORAGE_KEY = 'webatrice.boardLayoutMode';

export function readStoredBoardLayoutMode(): BoardLayoutMode {
  try {
    const raw = window.localStorage.getItem(LAYOUT_MODE_STORAGE_KEY);
    if (raw === 'grid' || raw === 'focus') {
      return raw;
    }
  } catch {
    // Ignore unavailable storage (private mode / tests).
  }
  return 'focus';
}

export function writeStoredBoardLayoutMode(mode: BoardLayoutMode): void {
  try {
    window.localStorage.setItem(LAYOUT_MODE_STORAGE_KEY, mode);
  } catch {
    // Ignore storage quota / access errors.
  }
}

export interface BoardCell {
  playerId: number;
  isLocal: boolean;
  // true for every row above the bottom row, so opponents' cards face inward.
  mirrored: boolean;
  // whether the local user can act on this seat (own seat, or judge).
  canAct: boolean;
  // whether this seat renders its own inline hand (omniscient games).
  showHand: boolean;
  row: number;
  col: number;
  /** Number of grid columns this cell spans (defaults to 1). */
  colSpan?: number;
}

export interface GameBoardLayout {
  cells: BoardCell[]; // placed active players in join order
  columns: number;
  rows: number;
  /** Effective layout mode: 'focus' is only active when 3+ players are seated. */
  mode: BoardLayoutMode;
  /** Explicit CSS grid-template-columns for focus/spotlight layouts. */
  gridTemplateColumns?: string;
  /** Explicit CSS grid-template-rows for focus/spotlight layouts. */
  gridTemplateRows?: string;
  /** Active spotlighted opponent playerId (when in focus mode and matching an opponent cell). */
  spotlightPlayerId: number | null;
  // 'bar' renders a single bottom hand for the local player; 'inline' renders a
  // hand inside each board whose hand is visible (omniscient / spectators_see_everything).
  handMode: 'bar' | 'inline';
  // the seat whose hand fills the bottom bar (only set in 'bar' mode).
  bottomHand: { playerId: number; canAct: boolean } | undefined;
}

export type RotationStep = 1 | -1;
export const ROTATE_CLOCKWISE: RotationStep = -1;
export const ROTATE_COUNTERCLOCKWISE: RotationStep = 1;

const EMPTY_LAYOUT: GameBoardLayout = {
  cells: [],
  columns: 1,
  rows: 1,
  mode: 'grid',
  spotlightPlayerId: null,
  handMode: 'bar',
  bottomHand: undefined,
};

function buildFocusGridColumns(opponents: readonly number[], spotlightId: number | null): string {
  if (spotlightId == null || !opponents.includes(spotlightId)) {
    return `repeat(${opponents.length}, minmax(0, 1fr))`;
  }
  const spotlightWeight = opponents.length >= 4 ? '2.6fr' : '2.3fr';
  const compactWeight = opponents.length === 2 ? '0.7fr' : '0.85fr';
  return opponents
    .map((id) => `minmax(0, ${id === spotlightId ? spotlightWeight : compactWeight})`)
    .join(' ');
}

export function useGameBoardLayout(
  game: GameEntry | undefined,
  rotation = 0,
  minPlayersForMultiColumn: number = PREFERENCE_DEFAULTS.minPlayersForMultiColumnLayout,
  requestedMode: BoardLayoutMode = 'grid',
  spotlightPlayerId: number | null = null,
): GameBoardLayout {
  const selectPlayerIds = useMemo(() => lruMemoize(
    (entry: GameEntry | undefined) => entry ? games.seatedPlayersOf(entry).map((p) => p.properties.playerId) : [],
    { resultEqualityCheck: shallowEqual },
  ), []);
  const players = selectPlayerIds(game);
  const isSpectator = game?.spectator;
  const localPlayerId = game?.localPlayerId;
  const judge = game?.judge;
  const turnControlled = game !== undefined && games.viewedTurnControllerOf(game) !== undefined;
  const omniscient = game?.info?.spectatorsOmniscient === true;
  return useMemo<GameBoardLayout>(() => {
    if (localPlayerId === undefined || isSpectator === undefined || judge === undefined) {
      return EMPTY_LAYOUT;
    }

    const n = players.length;
    if (n === 0) {
      return EMPTY_LAYOUT;
    }

    const access = { spectator: isSpectator, localPlayerId, judge, turnControlled };

    // A seated player always sees their own hand; other hands are revealed only when
    // the server marks the game omniscient (spectators_see_everything). More than one
    // visible hand renders inline per board, otherwise a single bottom bar.
    const visibleHand = new Set<number>();
    for (const playerId of players) {
      if ((!isSpectator && playerId === localPlayerId) || omniscient) {
        visibleHand.add(playerId);
      }
    }
    const handMode: 'bar' | 'inline' = visibleHand.size > 1 ? 'inline' : 'bar';
    const bottomHand =
      handMode === 'bar' && visibleHand.has(localPlayerId)
        ? { playerId: localPlayerId, canAct: computeCanAct(access, localPlayerId) }
        : undefined;

    const localIndex = isSpectator
      ? -1
      : players.findIndex((p) => p === localPlayerId);
    const start = (((Math.max(localIndex, 0) + rotation) % n) + n) % n;
    const ring = [...players.slice(start), ...players.slice(0, start)];

    // Focus layout for 3+ seated players: anchored/local seat gets full-width bottom (~56% height),
    // opponents sit across a compact top row (~44% height) with click-to-spotlight expansion.
    if (requestedMode === 'focus' && n >= 3) {
      const focusSeatId = ring[0];
      const opponents = ring.slice(1);
      const activeSpotlight = spotlightPlayerId != null && opponents.includes(spotlightPlayerId)
        ? spotlightPlayerId
        : null;

      const cells: BoardCell[] = [
        {
          playerId: focusSeatId,
          isLocal: !isSpectator && focusSeatId === localPlayerId,
          mirrored: false,
          canAct: computeCanAct(access, focusSeatId),
          showHand: handMode === 'inline' && visibleHand.has(focusSeatId),
          row: 1,
          col: 0,
          colSpan: opponents.length,
        },
        ...opponents.map((playerId, col) => ({
          playerId,
          isLocal: !isSpectator && playerId === localPlayerId,
          mirrored: true,
          canAct: computeCanAct(access, playerId),
          showHand: handMode === 'inline' && visibleHand.has(playerId),
          row: 0,
          col,
          colSpan: 1,
        })),
      ];

      return {
        cells,
        columns: opponents.length,
        rows: 2,
        mode: 'focus',
        gridTemplateColumns: buildFocusGridColumns(opponents, activeSpotlight),
        gridTemplateRows: activeSpotlight != null
          ? 'minmax(0, 50fr) minmax(0, 50fr)'
          : 'minmax(0, 44fr) minmax(0, 56fr)',
        spotlightPlayerId: activeSpotlight,
        handMode,
        bottomHand,
      };
    }

    const columns = n >= minPlayersForMultiColumn ? 2 : 1;
    const rows = Math.ceil(n / columns);

    // Around-the-table cell path: up the left column (bottom -> top), then
    // (2-column only) down the right column (top -> bottom). path[0] is bottom-left.
    const path: number[] = [];
    for (let r = rows - 1; r >= 0; r--) {
      path.push(r * columns);
    }
    if (columns === 2) {
      for (let r = 0; r < rows; r++) {
        path.push(r * columns + 1);
      }
    }

    const cells: BoardCell[] = ring.map((playerId, k) => {
      const index = path[k];
      const row = Math.floor(index / columns);
      const col = index % columns;
      return {
        playerId,
        isLocal: !isSpectator && playerId === localPlayerId,
        mirrored: row < rows - 1,
        canAct: computeCanAct(access, playerId),
        showHand: handMode === 'inline' && visibleHand.has(playerId),
        row,
        col,
      };
    });

    return { cells, columns, rows, mode: 'grid', spotlightPlayerId: null, handMode, bottomHand };
  }, [
    players, isSpectator, localPlayerId, judge, turnControlled, omniscient, rotation, minPlayersForMultiColumn, requestedMode,
    spotlightPlayerId,
  ]);
}
