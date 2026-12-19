import { create } from '@bufbuild/protobuf';
import { WebClient } from '../../WebClient';

import { Command_RemoveUserBanner_ext, Command_RemoveUserBannerSchema, Response_RemoveUserBanner_ext } from '../../generated';

export function removeUserBanner(
  userName: string,
  onResult?: (info: { userName: string; hadBanner: boolean }) => void,
): void {
  WebClient.instance.protobuf.sendModeratorCommand(
    Command_RemoveUserBanner_ext,
    create(Command_RemoveUserBannerSchema, { userName }),
    {
      responseExt: Response_RemoveUserBanner_ext,
      onSuccess: (response) => {
        onResult?.({ userName: response.userName || userName, hadBanner: response.hadBanner });
      },
      onError: (responseCode, _raw, failure) => {
        WebClient.instance.response.moderator.commandFailed?.('removeUserBanner', responseCode, userName, failure);
      },
    },
  );
}
