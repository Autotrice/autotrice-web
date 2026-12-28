import { useState } from 'react';

import { useReduxEffect } from '@app/hooks';
import { server } from '@autotrice/data';
import { Response_ResponseCode } from '@autotrice/sockatrice/generated';

export type RequestPasswordResetError = 'failed' | 'noEmail' | null;

export interface RequestPasswordResetForm {
  error: RequestPasswordResetError;
  setError: (v: RequestPasswordResetError) => void;
  isMFA: boolean;
  setIsMFA: (v: boolean) => void;
}

export function useRequestPasswordResetForm(): RequestPasswordResetForm {
  const [error, setErrorState] = useState<RequestPasswordResetError>(null);
  const [isMFA, setIsMFA] = useState(false);

  useReduxEffect<{ responseCode?: number } | undefined>(({ payload }) => {
    setErrorState(payload?.responseCode === Response_ResponseCode.RespAccountHasNoEmail ? 'noEmail' : 'failed');
  }, server.Types.RESET_PASSWORD_FAILED, []);

  useReduxEffect(() => {
    setIsMFA(true);
  }, server.Types.RESET_PASSWORD_CHALLENGE, []);

  return { error, setError: setErrorState, isMFA, setIsMFA };
}
