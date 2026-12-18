import { create } from '@bufbuild/protobuf';
import { WebClient } from '../../WebClient';
import type { RequestId } from '../../types/RequestId';

import { Command_ReportReopen_ext, Command_ReportReopenSchema } from '../../generated';

export function reportReopen(reportId: number, reopenNote?: string, ...correlation: [requestId?: RequestId]): void {
  WebClient.instance.protobuf.sendModeratorCommand(
    Command_ReportReopen_ext,
    create(Command_ReportReopenSchema, { reportId, reopenNote }),
    {
      onSuccess: () => {
        WebClient.instance.response.moderator.reportReopened?.(reportId, ...correlation);
      },
      onError: (responseCode, _raw, failure) => {
        WebClient.instance.response.moderator.commandFailed?.('reportReopen', responseCode, String(reportId), failure, ...correlation);
      },
    },
  );
}
