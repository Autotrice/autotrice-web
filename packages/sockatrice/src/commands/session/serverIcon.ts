import { create } from '@bufbuild/protobuf';

import {
  Command_GetServerIcon_ext,
  Command_GetServerIconSchema,
  Response_GetServerIcon_ext,
} from '../../generated';
import { WebClient } from '../../WebClient';

export type GetServerIconResult =
  | { kind: 'ok'; hash: string; image?: Uint8Array; url?: string }
  | { kind: 'unavailable' };

/** Fetches the server's active custom icon (PNG bytes or http/https URL). Always resolves. */
export function getServerIcon(): Promise<GetServerIconResult> {
  return new Promise((resolve) => {
    WebClient.instance.protobuf.sendSessionCommand(
      Command_GetServerIcon_ext,
      create(Command_GetServerIconSchema),
      {
        responseExt: Response_GetServerIcon_ext,
        onSuccess: (resp) =>
          resolve({
            kind: 'ok',
            hash: resp.hash ?? '',
            image: resp.image?.length ? resp.image : undefined,
            url: resp.url || undefined,
          }),
        onError: () => resolve({ kind: 'unavailable' }),
      },
    );
  });
}
