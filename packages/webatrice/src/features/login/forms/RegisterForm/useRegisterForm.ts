import { useCallback } from 'react';
import { useSelector, useStore } from 'react-redux';
import { useTranslation } from 'react-i18next';

import { useToast } from '@app/components';
import { useReduxEffect } from '@app/hooks';
import type { HostDTO } from '@app/services';
import type { RootState } from '@app/store';
import { server } from '@autotrice/data';
import type { WebsocketTypes } from '@autotrice/sockatrice/types';

import { describeUsernameRules } from '../../usernameRules';
import { getHostKey } from '@app/utils';
import { registrationAttempt, useRegistrationAttempt } from '../../registrationAttempt';
import { isRegistrationDisabledError, registrationDisabledHosts } from '../../registrationConfig';
import type { RegisterFormValues } from './registerFormSchema';

export interface RegisterForm {
  emailRequired: boolean;
  emailError: string | null;
  passwordError: string | null;
  userNameError: string | null;
  error: string | null;
  /** What the user submitted last, to refill the form after the server rejected it. */
  submittedValues: RegisterFormValues | null;
  onHostChange: (host: HostDTO | undefined) => void;
  onEmailChange: (email: string | undefined) => void;
  onPasswordChange: (password: string | undefined) => void;
  onUserNameChange: (userName: string | undefined) => void;
}

// A server error belongs to the value the server saw. Editing the field clears
// it; the form refilling itself with that same value after a remount does not.
const editedSinceSubmit = (field: 'userName' | 'email' | 'password', value: string | undefined): boolean =>
  (value ?? '') !== (registrationAttempt.get().values?.[field] ?? '');

export function useRegisterForm(): RegisterForm {
  const { t } = useTranslation();
  const store = useStore<RootState>();
  const attempt = useRegistrationAttempt();
  const storedError = useSelector(server.Selectors.getRegistrationError);
  const { openToast } = useToast({
    key: 'registration-success',
    children: t('RegisterForm.toast.registerSuccess'),
  });

  const onHostChange = useCallback((host: HostDTO | undefined) => {
    if (host?.id !== registrationAttempt.get().values?.selectedHost?.id) {
      registrationAttempt.clearEmailRequired();
    }
  }, []);
  const onEmailChange = useCallback((email: string | undefined) => {
    if (editedSinceSubmit('email', email)) {
      registrationAttempt.clearFieldError('email');
    }
  }, []);
  const onPasswordChange = useCallback((password: string | undefined) => {
    if (editedSinceSubmit('password', password)) {
      registrationAttempt.clearFieldError('password');
    }
  }, []);
  const onUserNameChange = useCallback((userName: string | undefined) => {
    if (editedSinceSubmit('userName', userName)) {
      registrationAttempt.clearFieldError('userName');
    }
  }, []);

  // These run synchronously on dispatch, before the disconnect that follows a
  // rejection remounts this form, so the reasons land in registrationAttempt.
  useReduxEffect(() => {
    registrationAttempt.emailRequired();
  }, server.Types.REGISTRATION_REQUIRES_EMAIL);

  useReduxEffect(() => {
    openToast();
  }, server.Types.REGISTRATION_SUCCESS);

  useReduxEffect(() => {
    const error = server.Selectors.getRegistrationError(store.getState());
    registrationAttempt.rejected(error);
    if (isRegistrationDisabledError(error)) {
      const submittedHost = registrationAttempt.get().values?.selectedHost;
      if (submittedHost) {
        registrationDisabledHosts.markDisabled(getHostKey(submittedHost));
      }
    }
  }, server.Types.REGISTRATION_FAILED);

  useReduxEffect<{ error: string }>(({ payload: { error } }) => {
    registrationAttempt.fieldRejected('email', error);
  }, server.Types.REGISTRATION_EMAIL_ERROR);

  useReduxEffect<{ error: string }>(({ payload: { error } }) => {
    registrationAttempt.fieldRejected('password', error);
  }, server.Types.REGISTRATION_PASSWORD_ERROR);

  useReduxEffect<{ error: string; usernameRules?: WebsocketTypes.UsernameRules }>(({ payload: { error, usernameRules } }) => {
    registrationAttempt.fieldRejected('userName', usernameRules ? describeUsernameRules(t, usernameRules) : error);
  }, server.Types.REGISTRATION_USERNAME_ERROR, [t]);

  return {
    emailRequired: attempt.emailRequired,
    emailError: attempt.fieldErrors.email,
    passwordError: attempt.fieldErrors.password,
    userNameError: attempt.fieldErrors.userName,
    error: attempt.error ?? storedError,
    submittedValues: attempt.values,
    onHostChange,
    onEmailChange,
    onPasswordChange,
    onUserNameChange,
  };
}
