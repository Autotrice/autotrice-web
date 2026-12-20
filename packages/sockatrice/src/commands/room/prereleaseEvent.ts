import { create } from '@bufbuild/protobuf';
import { WebClient } from '../../WebClient';
import {
  Command_PrereleaseNextRound_ext,
  Command_PrereleaseNextRoundSchema,
  Command_PrereleaseSetResult_ext,
  Command_PrereleaseSetResultSchema,
  Command_PrereleaseTradingWindow_ext,
  Command_PrereleaseTradingWindowSchema,
  Response_ResponseCode,
  type PrereleaseSetResultParams,
} from '../../generated';

/** The server's answer to a prerelease host command: `RespOk`, or why it refused (round still open, not the host…). */
export interface PrereleaseCommandResult {
  ok: boolean;
  responseCode: number;
}

function answer(resolve: (r: PrereleaseCommandResult) => void) {
  return {
    onSuccess: () => resolve({ ok: true, responseCode: Response_ResponseCode.RespOk }),
    onError: (responseCode: number) => resolve({ ok: false, responseCode }),
  };
}

/** Host only: pairs the next Swiss round of the event run from lobby game `eventId`. Always resolves. */
export function prereleaseNextRound(roomId: number, eventId: number): Promise<PrereleaseCommandResult> {
  return new Promise((resolve) => {
    WebClient.instance.protobuf.sendRoomCommand(
      roomId,
      Command_PrereleaseNextRound_ext,
      create(Command_PrereleaseNextRoundSchema, { eventId }),
      answer(resolve)
    );
  });
}

/** Host only: records or corrects a table's result in the current round. Always resolves. */
export function prereleaseSetResult(roomId: number, params: PrereleaseSetResultParams): Promise<PrereleaseCommandResult> {
  return new Promise((resolve) => {
    WebClient.instance.protobuf.sendRoomCommand(
      roomId,
      Command_PrereleaseSetResult_ext,
      create(Command_PrereleaseSetResultSchema, params),
      answer(resolve)
    );
  });
}

/** Host only: opens or closes the event's trading window. Always resolves. */
export function prereleaseTradingWindow(
  roomId: number,
  eventId: number,
  open: boolean,
): Promise<PrereleaseCommandResult> {
  return new Promise((resolve) => {
    WebClient.instance.protobuf.sendRoomCommand(
      roomId,
      Command_PrereleaseTradingWindow_ext,
      create(Command_PrereleaseTradingWindowSchema, { eventId, open }),
      answer(resolve)
    );
  });
}
