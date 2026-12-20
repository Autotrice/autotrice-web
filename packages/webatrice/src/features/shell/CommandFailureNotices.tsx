import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { rooms, server } from '@autotrice/data';
import { Response_ResponseCode } from '@autotrice/sockatrice/generated';
import type { CommandFailedPayload, RoomCommandFailedPayload } from '@autotrice/data';

import { AlertDialog } from '@app/dialogs';
import { useCommandFailureMessage, useReduxEffect } from '@app/hooks';

interface Notice {
  title: string;
  message: string;
}

export default function CommandFailureNotices() {
  const { t } = useTranslation();
  const describeFailure = useCommandFailureMessage();
  const [notices, setNotices] = useState<Notice[]>([]);

  const push = (notice: Notice) => setNotices((queue) => [...queue, notice]);

  useReduxEffect<RoomCommandFailedPayload>(({ payload: { failure, responseCode } }) => {
    // The server refuses create-game with RespFunctionNotAllowed when automated card effects were
    // requested but it has no card scripts configured.
    const serverError = responseCode === Response_ResponseCode.RespFunctionNotAllowed
      ? t('CommandFailureNotices.createGame.notAllowed')
      : t('CommandFailureNotices.createGame.serverError');
    push({
      title: t('CommandFailureNotices.createGame.title'),
      message: describeFailure(failure, serverError),
    });
  }, rooms.Types.CREATE_GAME_FAILED, [describeFailure, t]);

  useReduxEffect<CommandFailedPayload>(({ payload: { failure } }) => {
    push({
      title: t('CommandFailureNotices.deckUpload.title'),
      message: describeFailure(failure, t('CommandFailureNotices.deckUpload.serverError')),
    });
  }, server.Types.DECK_UPLOAD_FAILED, [describeFailure, t]);

  const current = notices[0];
  if (!current) {
    return null;
  }

  return (
    <AlertDialog
      isOpen
      title={current.title}
      message={current.message}
      onDismiss={() => setNotices((queue) => queue.slice(1))}
    />
  );
}
