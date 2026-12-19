import type { AlertDialogNotice } from '@app/dialogs';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { usePushToast } from '@app/components';
import {
  useAdminLock,
  useAppIcon,
  useCommandFailureMessage,
  useReduxEffect,
  useUserCapabilities,
} from '@app/hooks';
import { tryFetchUrlAsPngBytes } from '@app/services';
import { useAppSelector } from '@app/store';
import { server } from '@cockatrice/datatrice';
import { useWebClient } from '@cockatrice/datatrice/react';
import type { SetServerIconInput, SetServerIconResult } from '@cockatrice/sockatrice';
import type { WebsocketTypes } from '@cockatrice/sockatrice/types';

import { useModeratorFunctions } from './useModeratorFunctions';

export interface Administration {
  adminFunctionsEnabled: boolean;
  moderatorFunctionsEnabled: boolean;
  isAdmin: boolean;
  locked: boolean;
  unlock: () => void;
  shutdownDialogOpen: boolean;
  openShutdownDialog: () => void;
  closeShutdownDialog: () => void;
  updateServerMessage: () => void;
  shutdownServer: (reason: string, minutes: number) => void;
  reloadConfig: () => void;
  grantReplayAccess: (replayId: number) => void;
  forceActivateUser: (userName: string) => void;
  supportsServerIcon: boolean;
  serverIconSrc: string;
  serverIconBusy: boolean;
  serverIconError: string | null;
  /** Resolves true when the server accepted the update; false keeps the picker's input for a retry. */
  setServerIconFromFile: (pngBytes: Uint8Array) => Promise<boolean>;
  setServerIconFromUrl: (url: string) => Promise<boolean>;
  resetServerIcon: () => Promise<boolean>;
  notice: AlertDialogNotice | null;
  dismissNotice: () => void;
}

interface AdminFailedPayload { command: WebsocketTypes.AdminCommandName; failure?: WebsocketTypes.CommandFailure }

const ADMIN_FAILURE_KEYS: Partial<Record<WebsocketTypes.AdminCommandName, string>> = {
  updateServerMessage: 'Administration.result.serverMessageFailed',
  shutdownServer: 'Administration.result.shutdownFailed',
  reloadConfig: 'Administration.result.configReloadFailed',
};

const SERVER_ICON_ERROR_KEYS: Record<Exclude<SetServerIconResult['kind'], 'ok'>, string> = {
  'not-an-image': 'Administration.result.serverIconError.notAnImage',
  'too-large': 'Administration.result.serverIconError.tooLarge',
  'bad-url': 'Administration.result.serverIconError.badUrl',
  failed: 'Administration.result.serverIconError.failed',
  unavailable: 'Administration.result.serverIconError.unavailable',
};

export function useAdministration(): Administration {
  const { t } = useTranslation();
  const webClient = useWebClient();
  const pushToast = usePushToast();
  const describeFailure = useCommandFailureMessage();
  const { isAdmin } = useUserCapabilities();
  const supportsServerIcon = useAppSelector(server.Selectors.getSupportsServerIcon);
  const { serverSrc: serverIconSrc } = useAppIcon();
  const [locked, setLocked] = useAdminLock();
  const [shutdownDialogOpen, setShutdownDialogOpen] = useState(false);
  const [notice, setNotice] = useState<AlertDialogNotice | null>(null);
  const [serverIconBusy, setServerIconBusy] = useState(false);
  const [serverIconError, setServerIconError] = useState<string | null>(null);

  const { grantReplayAccess, forceActivateUser } = useModeratorFunctions(setNotice);

  useReduxEffect(() => {
    pushToast(t('Administration.result.serverMessageUpdated'));
  }, server.Types.UPDATE_SERVER_MESSAGE, [t, pushToast]);
  useReduxEffect(() => {
    pushToast(t('Administration.result.shutdownScheduled'));
  }, server.Types.SHUTDOWN_SERVER, [t, pushToast]);
  useReduxEffect(() => {
    pushToast(t('Administration.result.configReloaded'));
  }, server.Types.RELOAD_CONFIG, [t, pushToast]);

  useReduxEffect<AdminFailedPayload>(({ payload }) => {
    const key = ADMIN_FAILURE_KEYS[payload.command];
    if (key) {
      setNotice({ title: t('Administration.result.errorTitle'), message: describeFailure(payload.failure, t(key)), severity: 'error' });
    }
  }, server.Types.ADMIN_COMMAND_FAILED, [t, describeFailure]);

  const shutdownServer = useCallback((reason: string, minutes: number) => {
    setShutdownDialogOpen(false);
    webClient.request.admin.shutdownServer(reason, minutes);
  }, [webClient]);

  const runServerIconUpdate = useCallback(
    async (resolveInput: () => Promise<SetServerIconInput>, isReset: boolean): Promise<boolean> => {
      setServerIconBusy(true);
      setServerIconError(null);
      try {
        const input = await resolveInput();
        const result = await webClient.request.admin.setServerIcon(input);
        if (result.kind === 'ok') {
          pushToast(t(isReset ? 'Administration.result.serverIconReset' : 'Administration.result.serverIconUpdated'));
          return true;
        }
        setServerIconError(t(SERVER_ICON_ERROR_KEYS[result.kind]));
        return false;
      } catch {
        // A missing command or a transport blow-up must be visible instead of silently doing nothing.
        setServerIconError(t(SERVER_ICON_ERROR_KEYS.failed));
        return false;
      } finally {
        setServerIconBusy(false);
      }
    },
    [pushToast, t, webClient],
  );

  const setServerIconFromFile = useCallback(
    (pngBytes: Uint8Array) => runServerIconUpdate(async () => ({ image: pngBytes }), false),
    [runServerIconUpdate],
  );

  const setServerIconFromUrl = useCallback(
    (url: string) => runServerIconUpdate(async () => {
      const png = await tryFetchUrlAsPngBytes(url);
      return png ? { image: png } : { url };
    }, false),
    [runServerIconUpdate],
  );

  const resetServerIcon = useCallback(
    () => runServerIconUpdate(async () => null, true),
    [runServerIconUpdate],
  );

  return {
    adminFunctionsEnabled: isAdmin && !locked,
    moderatorFunctionsEnabled: !locked,
    isAdmin,
    locked,
    unlock: () => setLocked(false),
    shutdownDialogOpen,
    openShutdownDialog: () => setShutdownDialogOpen(true),
    closeShutdownDialog: () => setShutdownDialogOpen(false),
    updateServerMessage: () => webClient.request.admin.updateServerMessage(),
    shutdownServer,
    reloadConfig: () => webClient.request.admin.reloadConfig(),
    grantReplayAccess,
    forceActivateUser,
    supportsServerIcon,
    serverIconSrc,
    serverIconBusy,
    serverIconError,
    setServerIconFromFile,
    setServerIconFromUrl,
    resetServerIcon,
    notice,
    dismissNotice: () => setNotice(null),
  };
}
