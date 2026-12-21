import { useMemo } from 'react';

import { useWebClient } from '@autotrice/data/react';

export interface UndoToRecordOptions {
  onSuccess?: () => void;
  onError?: (responseCode: number) => void;
}

export interface UndoHistoryCommands {
  /** Undoes the latest resolve record only. */
  undoLatest(): void;
  /** Undoes every resolve record with id >= toRecordId, newest first; the server may stop early at a blocked one. */
  undoToRecord(toRecordId: number, options: UndoToRecordOptions): void;
  undoDraw(): void;
  undoMana(): void;
}

/** Undo command port for the undo-history panel: resolve records, draws and mana, each with its own command. */
export function useUndoHistoryCommands(gameId: number | undefined): UndoHistoryCommands | undefined {
  const webClient = useWebClient();
  return useMemo(() => {
    if (gameId == null) {
      return undefined;
    }
    return {
      undoLatest: () => webClient.request.game.undoResolve(gameId),
      undoToRecord: (toRecordId, options) => webClient.request.game.undoResolve(gameId, toRecordId, options),
      undoDraw: () => webClient.request.game.undoDraw(gameId),
      undoMana: () => webClient.request.game.undoMana(gameId),
    };
  }, [gameId, webClient]);
}
