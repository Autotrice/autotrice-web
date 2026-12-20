import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';

import { Response_ResponseCode } from '@autotrice/sockatrice/generated';
import type { WebsocketTypes } from '@autotrice/sockatrice/types';
import { usePushToast } from '@app/components';
import { useCommandFailureMessage } from '@app/hooks';

import { useGameReadOnly } from '../components/ui/GameReadOnlyContext';

// Response codes worth a specific sentence: the transport ones plus the refusals a game command
// actually comes back with. Everything else falls back to the caller's message or the generic one.
const RESPONSE_KEYS: Partial<Record<number, string>> = {
  [Response_ResponseCode.RespNotConnected]: 'GameCommandFailure.notConnected',
  [Response_ResponseCode.RespLoginNeeded]: 'GameCommandFailure.loginNeeded',
  [Response_ResponseCode.RespFunctionNotAllowed]: 'GameCommandFailure.notAllowed',
  [Response_ResponseCode.RespGameNotStarted]: 'GameCommandFailure.gameNotStarted',
};

export type ReportGameCommandFailure = (
  failure: WebsocketTypes.CommandFailure | undefined,
  responseCode: number,
  fallback?: string,
) => void;

/**
 * Reports a refused game command with one error toast: the transport reason when the command never
 * reached the server, a specific sentence for the known response codes, else @p fallback or the
 * generic message with the numeric code. Silent in read-only replay, where nothing can be refused.
 */
export function useGameCommandFailure(): ReportGameCommandFailure {
  const { t } = useTranslation();
  const pushToast = usePushToast();
  const readOnly = useGameReadOnly();
  const commandFailureMessage = useCommandFailureMessage();

  return useCallback<ReportGameCommandFailure>((failure, responseCode, fallback) => {
    if (readOnly) {
      return;
    }
    const responseKey = RESPONSE_KEYS[responseCode];
    const message = failure
      ? commandFailureMessage(failure, '')
      : responseKey
        ? t(responseKey)
        : fallback ?? t('GameCommandFailure.generic', { code: responseCode });
    pushToast(message, { severity: 'error', sessionScoped: true });
  }, [commandFailureMessage, pushToast, readOnly, t]);
}
