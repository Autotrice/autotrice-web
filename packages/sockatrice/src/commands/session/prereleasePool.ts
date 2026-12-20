import { create, getExtension, hasExtension } from '@bufbuild/protobuf';
import type { GenExtension } from '@bufbuild/protobuf/codegenv2';
import { WebClient } from '../../WebClient';
import {
  Command_PrereleasePoolClear_ext,
  Command_PrereleasePoolClearSchema,
  Command_PrereleasePoolGet_ext,
  Command_PrereleasePoolGetSchema,
  Command_PrereleasePoolSubmit_ext,
  Command_PrereleasePoolSubmitSchema,
  Command_PrereleasePoolUpdate_ext,
  Command_PrereleasePoolUpdateSchema,
  PrereleasePoolCardSchema,
  Response_PrereleasePool_ext,
  Response_PrereleasePool_Status,
  type PrereleasePoolCard,
  type Response,
  type SessionCommand,
  type Response_PrereleasePool,
} from '../../generated';

/** One pooled card as the client knows it (one entry per printing, `count` copies). */
export interface PrereleasePoolEntry {
  name: string;
  set?: string;
  collectorNumber?: string;
  providerId?: string;
  foil?: boolean;
  count?: number;
}

/**
 * What the server said about a prerelease event pool (cockatrice-commander#719).
 * - `ok`: the pool as the server holds it.
 * - `already-submitted`: a pool exists for this event (the host can clear it).
 * - `no-pool` / `no-event` / `not-host` / `invalid`: refused; `message` explains.
 * - `unavailable`: the server doesn't know the command, or the connection failed.
 */
export type PrereleasePoolResult =
  | { kind: 'ok'; cards: PrereleasePoolEntry[] }
  | { kind: 'already-submitted'; message: string }
  | { kind: 'no-pool'; message: string }
  | { kind: 'no-event'; message: string }
  | { kind: 'not-host'; message: string }
  | { kind: 'invalid'; message: string }
  | { kind: 'unavailable' };

function fromCard(card: PrereleasePoolCard): PrereleasePoolEntry {
  return {
    name: card.name,
    set: card.set || undefined,
    collectorNumber: card.collectorNumber || undefined,
    providerId: card.providerId || undefined,
    foil: card.foil || undefined,
    count: card.count || 1,
  };
}

export function toPoolResult(resp: Response_PrereleasePool | undefined): PrereleasePoolResult {
  if (!resp) {
    return { kind: 'unavailable' };
  }
  const message = resp.message ?? '';
  switch (resp.status) {
    case Response_PrereleasePool_Status.OK:
      return { kind: 'ok', cards: resp.card.map(fromCard) };
    case Response_PrereleasePool_Status.ALREADY_SUBMITTED:
      return { kind: 'already-submitted', message };
    case Response_PrereleasePool_Status.NO_POOL:
      return { kind: 'no-pool', message };
    case Response_PrereleasePool_Status.NO_SUCH_EVENT:
      return { kind: 'no-event', message };
    case Response_PrereleasePool_Status.NOT_HOST:
      return { kind: 'not-host', message };
    case Response_PrereleasePool_Status.INVALID:
      return { kind: 'invalid', message };
    default:
      return { kind: 'unavailable' };
  }
}

/** A refusal still carries the pool response (with its status); anything else is `unavailable`. */
function fromRaw(raw: Response | undefined): PrereleasePoolResult {
  return raw && hasExtension(raw, Response_PrereleasePool_ext)
    ? toPoolResult(getExtension(raw, Response_PrereleasePool_ext))
    : { kind: 'unavailable' };
}

function send<V>(ext: GenExtension<SessionCommand, V>, message: V): Promise<PrereleasePoolResult> {
  return new Promise((resolve) => {
    WebClient.instance.protobuf.sendSessionCommand(ext, message, {
      responseExt: Response_PrereleasePool_ext,
      onSuccess: (resp) => resolve(toPoolResult(resp)),
      onError: (_code, raw) => resolve(fromRaw(raw)),
    });
  });
}

export function buildPrereleasePoolSubmit(eventId: number, cards: readonly PrereleasePoolEntry[]) {
  return create(Command_PrereleasePoolSubmitSchema, {
    eventId,
    card: cards.map((c) =>
      create(PrereleasePoolCardSchema, {
        name: c.name,
        set: c.set ?? '',
        collectorNumber: c.collectorNumber ?? '',
        providerId: c.providerId ?? '',
        foil: c.foil ?? false,
        count: c.count ?? 1,
      })
    ),
  });
}

/** Submits the caller's opened pool for an event, once. Always resolves. */
export function prereleasePoolSubmit(eventId: number, cards: readonly PrereleasePoolEntry[]): Promise<PrereleasePoolResult> {
  return send(Command_PrereleasePoolSubmit_ext, buildPrereleasePoolSubmit(eventId, cards));
}

/** The caller's own pool, or (host only) `userName`'s. Always resolves. */
export function prereleasePoolGet(eventId: number, userName = ''): Promise<PrereleasePoolResult> {
  return send(Command_PrereleasePoolGet_ext, create(Command_PrereleasePoolGetSchema, { eventId, userName }));
}

/** Host only: clears `userName`'s pool so they can open and submit again. Always resolves. */
export function prereleasePoolClear(eventId: number, userName: string): Promise<PrereleasePoolResult> {
  return send(Command_PrereleasePoolClear_ext, create(Command_PrereleasePoolClearSchema, { eventId, userName }));
}

/** Replaces the caller's pool during the host's trading window. Always resolves. */
export function prereleasePoolUpdate(eventId: number, cards: readonly PrereleasePoolEntry[]): Promise<PrereleasePoolResult> {
  return send(
    Command_PrereleasePoolUpdate_ext,
    create(Command_PrereleasePoolUpdateSchema, {
      eventId,
      card: cards.map((c) =>
        create(PrereleasePoolCardSchema, {
          name: c.name,
          set: c.set ?? '',
          collectorNumber: c.collectorNumber ?? '',
          providerId: c.providerId ?? '',
          foil: c.foil ?? false,
          count: c.count ?? 1,
        })
      ),
    })
  );
}
