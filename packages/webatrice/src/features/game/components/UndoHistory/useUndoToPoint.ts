import { useCallback, useState } from 'react';
import { useStore } from 'react-redux';
import { games } from '@autotrice/data';
import { Response_ResponseCode } from '@autotrice/sockatrice/generated';
import type { RootState } from '@app/store';

import type { UndoHistoryCommands } from '../ui/GameBoardCell/useUndoHistoryCommands';

export type UndoToPointResult =
  | { status: 'done'; undone: number }
  | { status: 'partial'; undone: number; total: number; blockedBy: string; reason: string }
  | { status: 'refused' }
  | { status: 'busy' }
  | { status: 'failed'; undone: number; total: number };

/**
 * Sends Command_UndoResolve with `to_record_id` and works out what happened from the store once the server
 * answers: the history event (the new list) and any UNDO_RESOLVE_FAILED notice arrive before the response.
 * A refusal (RespFunctionNotAllowed) or a second request at once (RespTooManyRequests) is reported, never
 * pre-empted by the client. A range with other players' actions opens a rewind request instead (see RewindVoteBanner).
 */
export function useUndoToPoint(gameId: number | undefined, commands: UndoHistoryCommands | undefined) {
  const store = useStore<RootState>();
  const [result, setResult] = useState<UndoToPointResult | null>(null);

  const run = useCallback((toRecordId: number) => {
    if (gameId == null || commands == null) {
      return;
    }
    const startedAt = Date.now();
    const startState = store.getState();
    const localPlayerId = games.Selectors.getGame(startState, gameId)?.localPlayerId;
    // Frozen at send time: records that arrive during the round trip are neither in the total nor counted as undone.
    const targetIds = games.Selectors.getResolveHistory(startState, gameId)
      .filter((entry) => entry.id >= toRecordId).map((entry) => entry.id);
    const total = targetIds.length;
    // The log is bounded and may be trimmed or replaced during the round trip: keep the tail message itself so
    // only notices appended after the send are attributed to this request (a late stale notice is not ours).
    const messagesAtSend = games.Selectors.getMessages(startState, gameId);
    const messageAnchor = messagesAtSend[messagesAtSend.length - 1];
    setResult(null);

    const settle = (code?: number) => {
      const state = store.getState();
      const remaining = new Set(games.Selectors.getResolveHistory(state, gameId).map((entry) => entry.id));
      // Clamped: a bounded history may have dropped old ids, which must never report more undone than the range.
      const undone = Math.min(total, targetIds.filter((id) => !remaining.has(id)).length);
      if (code === Response_ResponseCode.RespFunctionNotAllowed) {
        setResult({ status: 'refused' });
        return;
      }
      if (code === Response_ResponseCode.RespTooManyRequests) {
        setResult({ status: 'busy' });
        return;
      }
      if (games.Selectors.getRewindRequest(state, gameId) != null) {
        // The range holds other players' actions: nothing is undone yet, the request banner takes over.
        setResult(null);
        return;
      }
      const messages = games.Selectors.getMessages(state, gameId);
      const anchorAt = messageAnchor === undefined ? -1 : messages.indexOf(messageAnchor);
      // Once the anchor is trimmed away, the send time is the only way left to tell old notices from new ones.
      const afterSend = anchorAt >= 0
        ? messages.slice(anchorAt + 1)
        : messages.filter((message) => message.timeReceived >= startedAt);
      const blocking = [...afterSend]
        .reverse()
        .find((message) => message.descriptor?.kind === 'undoResolveFailed' && message.playerId === localPlayerId);
      if (blocking?.descriptor?.kind === 'undoResolveFailed' && undone < total) {
        setResult({
          status: 'partial',
          undone,
          total,
          blockedBy: blocking.descriptor.params.cardName,
          reason: blocking.descriptor.params.reason,
        });
      } else if (code !== undefined || undone < total) {
        setResult({ status: 'failed', undone, total });
      } else {
        setResult({ status: 'done', undone });
      }
    };

    commands.undoToRecord(toRecordId, {
      onSuccess: () => settle(),
      onError: (code) => settle(code),
    });
  }, [gameId, store, commands]);

  return { run, result, clearResult: () => setResult(null) };
}
