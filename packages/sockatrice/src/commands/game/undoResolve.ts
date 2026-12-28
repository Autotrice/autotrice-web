import { create } from '@bufbuild/protobuf';
import { Command_UndoResolve_ext, Command_UndoResolveSchema } from '../../generated';
import type { CommandOptionsWithoutResponse } from '../../services/command-options';
import { WebClient } from '../../WebClient';

/**
 * Asks the server to undo resolved spells (games with automated card effects).
 * Without `toRecordId` only the latest record is undone; with it every record whose id is >= `toRecordId`
 * is undone, newest first (ids come from `Event_ResolveHistoryChanged` / `ServerInfo_ResolveHistoryEntry`).
 */
export function undoResolve(
  gameId: number,
  toRecordId?: number,
  options?: Omit<CommandOptionsWithoutResponse, 'judgeTargetId'>,
): void {
  WebClient.instance.protobuf.sendGameCommand(
    gameId,
    Command_UndoResolve_ext,
    create(Command_UndoResolveSchema, toRecordId === undefined ? {} : { toRecordId }),
    options,
  );
}
