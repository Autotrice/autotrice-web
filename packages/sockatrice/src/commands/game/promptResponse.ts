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
export function promptResponse(gameId: number, params: PromptResponseParams, result?: PromptResponseResult): void {
  const message = create(Command_PromptResponseSchema, params);
  if (!result) {
    WebClient.instance.protobuf.sendGameCommand(gameId, Command_PromptResponse_ext, message);
    return;
  }
  WebClient.instance.protobuf.sendGameCommand(gameId, Command_PromptResponse_ext, message, {
    onSuccess: () => result.onAccepted?.(),
    onError: (responseCode) => result.onRefused?.(responseCode),
  });
}
