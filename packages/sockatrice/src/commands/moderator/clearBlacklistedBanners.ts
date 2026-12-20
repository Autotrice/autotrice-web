import { create } from '@bufbuild/protobuf';
import { WebClient } from '../../WebClient';

import {
  Command_ClearBlacklistedBanners_ext,
  Command_ClearBlacklistedBannersSchema,
  Response_ClearBlacklistedBanners_ext,
} from '../../generated';

export function clearBlacklistedBanners(onDone?: () => void): void {
  WebClient.instance.protobuf.sendModeratorCommand(
    Command_ClearBlacklistedBanners_ext,
    create(Command_ClearBlacklistedBannersSchema),
    {
      responseExt: Response_ClearBlacklistedBanners_ext,
      onSuccess: () => {
        onDone?.();
      },
      onError: (responseCode, _raw, failure) => {
        WebClient.instance.response.moderator.commandFailed?.('clearBlacklistedBanners', responseCode, '', failure);
      },
    },
  );
}
