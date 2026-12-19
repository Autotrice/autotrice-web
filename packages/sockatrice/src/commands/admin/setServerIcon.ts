import { create, hasExtension } from '@bufbuild/protobuf';

import {
  Command_SetServerIcon_ext,
  Command_SetServerIconSchema,
  Response_SetServerIcon_ext,
  Response_SetServerIcon_Status,
  type Response_SetServerIcon,
} from '../../generated';
import { WebClient } from '../../WebClient';

export type SetServerIconInput = { image?: Uint8Array; url?: string } | null;

export type SetServerIconResult =
  | { kind: 'ok'; hash: string }
  | { kind: 'not-an-image' | 'too-large' | 'bad-url' | 'failed' | 'unavailable' };

export function buildSetServerIcon(input: SetServerIconInput) {
  if (!input) {
    return create(Command_SetServerIconSchema);
  }
  return create(Command_SetServerIconSchema, {
    ...(input.image?.length ? { image: input.image } : {}),
    ...(input.url ? { url: input.url.trim() } : {}),
  });
}

export function toSetServerIconResult(resp: Response_SetServerIcon): SetServerIconResult {
  switch (resp.status) {
    case Response_SetServerIcon_Status.OK:
      return { kind: 'ok', hash: resp.hash ?? '' };
    case Response_SetServerIcon_Status.NOT_AN_IMAGE:
      return { kind: 'not-an-image' };
    case Response_SetServerIcon_Status.TOO_LARGE:
      return { kind: 'too-large' };
    case Response_SetServerIcon_Status.BAD_URL:
      return { kind: 'bad-url' };
    default:
      return { kind: 'failed' };
  }
}

/** Admin only: updates or clears the server's default icon. Always resolves; never rejects. */
export function setServerIcon(input: SetServerIconInput): Promise<SetServerIconResult> {
  return new Promise((resolve) => {
    WebClient.instance.protobuf.sendAdminCommand(
      Command_SetServerIcon_ext,
      buildSetServerIcon(input),
      {
        responseExt: Response_SetServerIcon_ext,
        // An OK without the icon extension (an older server) must not read as a successful update:
        // the status field would default to OK and the page would claim the icon changed.
        onSuccess: (resp, raw) =>
          resolve(hasExtension(raw, Response_SetServerIcon_ext) ? toSetServerIconResult(resp) : { kind: 'failed' }),
        onError: () => resolve({ kind: 'unavailable' }),
      },
    );
  });
}
