import { create } from '@bufbuild/protobuf';
import { Command_PromptResponse_ext, Command_PromptResponseSchema, type PromptResponseParams } from '../../generated';
import { WebClient } from '../../WebClient';

/** Reports whether the server took the answer. A refused PICK_TEXT answer leaves the prompt open. */
export interface PromptResponseResult {
  onAccepted?: () => void;
  onRefused?: (responseCode: number) => void;
}

/**
 * Answers (or cancels) the server prompt a card resolve is waiting on. `option` holds indexes into the
 * options the server listed; `amount` is used by DIVIDE prompts; `text` is the typed answer of a PICK_TEXT
 * prompt (a card name).
 */
export function promptResponse(
  gameId: number,
  params: PromptResponseParams,
  result?: PromptResponseResult,
  // The seat answering (Autotrice/autotrice#2325): a test player's id answers as it, null as the user's own seat;
  // undefined answers as the game's current acting seat.
  actingPlayerId?: number | null,
): void {
  const message = create(Command_PromptResponseSchema, params);
  const acting = actingPlayerId !== undefined ? { actingPlayerId } : {};
  if (!result) {
    if (actingPlayerId !== undefined) {
      WebClient.instance.protobuf.sendGameCommand(gameId, Command_PromptResponse_ext, message, acting);
    } else {
      WebClient.instance.protobuf.sendGameCommand(gameId, Command_PromptResponse_ext, message);
    }
    return;
  }
  WebClient.instance.protobuf.sendGameCommand(gameId, Command_PromptResponse_ext, message, {
    ...acting,
    onSuccess: () => result.onAccepted?.(),
    onError: (responseCode) => result.onRefused?.(responseCode),
  });
}
