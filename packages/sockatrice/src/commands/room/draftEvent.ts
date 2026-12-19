import { create, getExtension, hasExtension } from '@bufbuild/protobuf';
import type { GenExtension } from '@bufbuild/protobuf/codegenv2';
import { WebClient } from '../../WebClient';
import {
  Command_DraftPick_ext,
  Command_DraftPickSchema,
  Command_DraftStart_ext,
  Command_DraftStartSchema,
  Command_DraftStatus_ext,
  Command_DraftStatusSchema,
  Command_DraftSubmitPacks_ext,
  Command_DraftSubmitPacksSchema,
  DraftPackSchema,
  PrereleasePoolCardSchema,
  Response_Draft_ext,
  Response_ResponseCode,
  type DraftPack,
  type Response,
  type Response_Draft,
  type RoomCommand,
} from '../../generated';

/** One card of an opened pack as the client knows it (one entry per copy). */
export interface DraftCardEntry {
  name: string;
  set?: string;
  collectorNumber?: string;
  providerId?: string;
  foil?: boolean;
}

/** The server's answer to a draft command: the response code and the Response_Draft payload, when it sent one. */
export interface DraftCommandResult {
  ok: boolean;
  responseCode: number;
  draft?: Response_Draft;
}

function card(entry: DraftCardEntry) {
  return create(PrereleasePoolCardSchema, {
    name: entry.name,
    set: entry.set ?? '',
    collectorNumber: entry.collectorNumber ?? '',
    providerId: entry.providerId ?? '',
    foil: entry.foil ?? false,
    count: 1,
  });
}

/** The opened packs as the wire message: one DraftPack per pack, one entry per card. */
export function buildDraftPacks(packs: readonly (readonly DraftCardEntry[])[]): DraftPack[] {
  return packs.map((entries) => create(DraftPackSchema, { card: entries.map(card) }));
}

function fromRaw(raw: Response | undefined): Response_Draft | undefined {
  return raw && hasExtension(raw, Response_Draft_ext) ? getExtension(raw, Response_Draft_ext) : undefined;
}

function send<V>(roomId: number, ext: GenExtension<RoomCommand, V>, value: V): Promise<DraftCommandResult> {
  return new Promise((resolve) => {
    WebClient.instance.protobuf.sendRoomCommand(roomId, ext, value, {
      responseExt: Response_Draft_ext,
      onSuccess: (draft) => resolve({ ok: true, responseCode: Response_ResponseCode.RespOk, draft }),
      onError: (responseCode, raw) => resolve({ ok: false, responseCode, draft: fromRaw(raw) }),
    });
  });
}

/** Host only: starts the draft in game `gameId` for `setCode`, `packs` packs per player. Always resolves. */
export function draftStart(roomId: number, gameId: number, setCode: string, packs = 3): Promise<DraftCommandResult> {
  return send(roomId, Command_DraftStart_ext, create(Command_DraftStartSchema, { gameId, setCode, packs }));
}

/** Submits every pack the caller opened, once. Always resolves. */
export function draftSubmitPacks(
  roomId: number,
  gameId: number,
  packs: readonly (readonly DraftCardEntry[])[],
): Promise<DraftCommandResult> {
  return send(
    roomId,
    Command_DraftSubmitPacks_ext,
    create(Command_DraftSubmitPacksSchema, { gameId, pack: buildDraftPacks(packs) }),
  );
}

/** Takes card `cardIndex` of the caller's pack; the host may name another player to pick for an absent one. */
export function draftPick(
  roomId: number,
  gameId: number,
  cardIndex: number,
  playerName = '',
): Promise<DraftCommandResult> {
  return send(roomId, Command_DraftPick_ext, create(Command_DraftPickSchema, { gameId, cardIndex, playerName }));
}

/** The caller's view of the draft, for a player who (re)joined the lobby. Always resolves. */
export function draftStatus(roomId: number, gameId: number): Promise<DraftCommandResult> {
  return send(roomId, Command_DraftStatus_ext, create(Command_DraftStatusSchema, { gameId }));
}
