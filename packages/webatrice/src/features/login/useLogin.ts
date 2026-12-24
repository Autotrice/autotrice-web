import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useToast } from '@app/components';
import { useFireOnce, useReduxEffect } from '@app/hooks';
import { useKnownHosts } from '@app/feature-widgets/known-hosts';
import { useWebClient } from '@autotrice/data/react';
import { server } from '@autotrice/data';
import { useAppSelector } from '@app/store';
import { getHostKey, getHostPort } from '@app/utils';
import { WebsocketTypes } from '@autotrice/sockatrice/types';
import { Response_ResponseCode } from '@autotrice/sockatrice/generated';

import type { LoginFormValues } from './forms/LoginForm/LoginForm';
import type { RegisterFormValues } from './forms/RegisterForm/RegisterForm';
import type { RequestPasswordResetFormValues } from './forms/RequestPasswordResetForm/RequestPasswordResetForm';
import type { ResetPasswordFormValues } from './forms/ResetPasswordForm/ResetPasswordForm';
import {
  activationAttempt,
  useActivationAttempt,
  type ActivationResendOutcome,
  type ActivationResendState,
} from './activationAttempt';
import { loginAttempt, useLoginAttemptFailed } from './loginAttempt';
import { useAutoLogin } from './useAutoLogin';
import { describeUsernameRules } from './usernameRules';
import { registrationAttempt, useRegistrationAttempt } from './registrationAttempt';
import { registrationRequiredHosts, useIsRegistrationDisabled, useIsRegistrationRequired } from './registrationConfig';
import { persistLoginCredentials } from './persistLoginCredentials';
import { autoLoginGate } from '../../services/session/autoLoginGate';

export interface LoginDialogState {
  passwordResetRequestDialog: boolean;
  resetPasswordDialog: boolean;
  registrationDialog: boolean;
  activationDialog: boolean;
}

export interface Login {
  description: string | undefined;
  passwordChangeRequired: boolean;
  loginFailed: boolean;
  isConnected: boolean;
  registrationDisabled: boolean;
  /** This server has refused an unregistered sign-in before: a password is required. */
  registrationRequired: boolean;
  /** The last sign-in was refused for want of an account, and the server takes registrations. */
  offerRegistration: boolean;
  dialogState: LoginDialogState;
  userToResetPassword: string | null;
  submitButtonDisabled: boolean;
  handleLogin: (form: LoginFormValues) => void;
  showDescription: () => boolean;
  handleRegistrationDialogSubmit: (form: RegisterFormValues) => void;
  handleAccountActivationDialogSubmit: (args: { token: string }) => void;
  /** Asks the server for the activation e-mail again, for the account the dialog is activating. */
  handleResendActivation: () => void;
  activationResend: ActivationResendState;
  handleRequestPasswordResetDialogSubmit: (form: RequestPasswordResetFormValues) => void;
  handleResetPasswordDialogSubmit: (form: ResetPasswordFormValues) => void;
  skipTokenRequest: (userName: string) => void;
  closeRequestPasswordResetDialog: () => void;
  openRequestPasswordResetDialog: () => void;
  closeResetPasswordDialog: () => void;
  closeRegistrationDialog: () => void;
  openRegistrationDialog: () => void;
  closeActivateAccountDialog: () => void;
}

// A rejected login ends with a disconnect, whose "Connection Closed" status
// replaces the reason Sockatrice set. A failure listed here keeps its own
// message, because the code outlives the disconnect.
const LOGIN_FAILURE_MESSAGE_KEYS: Partial<Record<number, string>> = {
  [Response_ResponseCode.RespPasswordChangeRequired]: 'Login.status.passwordChangeRequired',
  [Response_ResponseCode.RespServerFull]: 'Login.status.serverFull',
  [Response_ResponseCode.RespWrongPassword]: 'Login.status.wrongPassword',
  [Response_ResponseCode.RespUsernameInvalid]: 'Login.status.usernameInvalid',
  [Response_ResponseCode.RespWouldOverwriteOldSession]: 'Login.status.duplicateSession',
  [Response_ResponseCode.RespUserIsBanned]: 'Login.status.banned',
  [Response_ResponseCode.RespRegistrationRequired]: 'Login.status.registrationRequired',
  [Response_ResponseCode.RespAccountNotActivated]: 'Login.status.accountNotActivated',
  [Response_ResponseCode.RespAccountDisabled]: 'Login.status.accountDisabled',
  [Response_ResponseCode.RespTooManyRequests]: 'Login.status.tooManyAttempts',
};

/** The outcome of a refused resend: rate limited, not offered by this server, or anything else. */
export function resendFailureOutcome(responseCode?: number): ActivationResendOutcome {
  switch (responseCode) {
    case Response_ResponseCode.RespTooManyRequests:
      return 'tooMany';
    case Response_ResponseCode.RespFunctionNotAllowed:
    case Response_ResponseCode.RespInvalidCommand:
      return 'unsupported';
    default:
      return 'failed';
  }
}

export function useLogin(): Login {
  const rawDescription = useAppSelector((s) => server.Selectors.getDescription(s));
  const isConnected = useAppSelector(server.Selectors.getIsConnected);
  const connectionAttemptMade = useAppSelector(server.Selectors.getConnectionAttemptMade);
  const connectUnreachable = useAppSelector(server.Selectors.getConnectUnreachable);
  const loginFailureCode = useAppSelector(server.Selectors.getLoginFailureCode);
  const loginUsernameRules = useAppSelector(server.Selectors.getLoginUsernameRules);
  const registration = useRegistrationAttempt();
  const activation = useActivationAttempt();
  const webClient = useWebClient();
  const { t } = useTranslation();

  const rememberLoginRef = useRef<LoginFormValues | RegisterFormValues | null>(null);
  const knownHosts = useKnownHosts();
  const selectedHost = knownHosts.value?.selectedHost;
  const selectedHostKey = selectedHost ? getHostKey(selectedHost) : null;
  const registrationDisabled = useIsRegistrationDisabled(selectedHostKey);
  const attemptFailed = useLoginAttemptFailed(selectedHostKey);
  const registrationRequired = useIsRegistrationRequired(selectedHostKey);
  const refusedForRegistration = !isConnected && loginFailureCode === Response_ResponseCode.RespRegistrationRequired;

  useEffect(() => {
    if (refusedForRegistration && selectedHostKey) {
      registrationRequiredHosts.markRequired(selectedHostKey);
    }
  }, [refusedForRegistration, selectedHostKey]);

  const loginFailureKey = loginFailureCode === null
    ? undefined
    : (loginFailureCode === Response_ResponseCode.RespRegistrationRequired && registrationDisabled
      ? 'Login.status.registrationRequiredClosed'
      : LOGIN_FAILURE_MESSAGE_KEYS[loginFailureCode]);
  const passwordChangeRequired =
    !isConnected && loginFailureCode === Response_ResponseCode.RespPasswordChangeRequired;
  let description = rawDescription;
  if (!isConnected && connectUnreachable) {
    description = t('Login.status.serverUnreachable');
  } else if (!isConnected && loginFailureCode === Response_ResponseCode.RespUsernameInvalid && loginUsernameRules) {
    description = describeUsernameRules(t, loginUsernameRules);
  } else if (!isConnected && loginFailureKey) {
    description = t(loginFailureKey);
  } else if (!isConnected && (registration.failed || activation.dialogOpen)) {
    // The registration/activation dialog explains what happened; the "Connection Closed"
    // left by the disconnect that followed it says nothing useful.
    description = undefined;
  }

  const loginFailed = !isConnected && attemptFailed;
  const [otherDialogs, setDialogState] = useState<Omit<LoginDialogState, 'registrationDialog' | 'activationDialog'>>({
    passwordResetRequestDialog: false,
    resetPasswordDialog: false,
  });
  // Kept outside React: rejected registrations and activation prompts disconnect, which remounts this page.
  const dialogState: LoginDialogState = {
    ...otherDialogs,
    registrationDialog: registration.dialogOpen,
    activationDialog: activation.dialogOpen,
  };
  const [userToResetPassword, setUserToResetPassword] = useState<string | null>(null);

  const passwordResetToast = useToast({
    key: 'password-reset-success',
    children: t('Login.toasts.passwordResetSuccessToast'),
  });
  const accountActivatedToast = useToast({
    key: 'account-activation-success',
    children: t('Login.toasts.accountActivationSuccess'),
  });

  const closeRequestPasswordResetDialog = () => {
    setDialogState((s) => ({ ...s, passwordResetRequestDialog: false }));
  };

  const openRequestPasswordResetDialog = () => {
    setDialogState((s) => ({ ...s, passwordResetRequestDialog: true }));
  };

  const closeResetPasswordDialog = () => {
    setDialogState((s) => ({ ...s, resetPasswordDialog: false }));
  };

  const openResetPasswordDialog = () => {
    setDialogState((s) => ({ ...s, resetPasswordDialog: true }));
  };

  const closeRegistrationDialog = () => {
    registrationAttempt.close();
  };

  const openRegistrationDialog = () => {
    if (registrationDisabled) {
      return;
    }
    registrationAttempt.open();
  };

  const closeActivateAccountDialog = () => {
    activationAttempt.close();
  };

  useReduxEffect(() => {
    closeRequestPasswordResetDialog();
    openResetPasswordDialog();
  }, server.Types.RESET_PASSWORD_REQUESTED, []);

  useReduxEffect(() => {
    passwordResetToast.openToast();
    closeResetPasswordDialog();
  }, server.Types.RESET_PASSWORD_SUCCESS, []);

  useReduxEffect(() => {
    accountActivatedToast.openToast();
    activationAttempt.close();
  }, server.Types.ACCOUNT_ACTIVATION_SUCCESS, []);

  useReduxEffect<{ options: WebsocketTypes.PendingActivationContext }>(({ payload: { options } }) => {
    const password = rememberLoginRef.current?.password || registrationAttempt.get().values?.password || undefined;
    activationAttempt.open(options, password);
    closeRegistrationDialog();
  }, server.Types.ACCOUNT_AWAITING_ACTIVATION, []);

  const onSubmitLogin = useCallback((loginForm: LoginFormValues) => {
    autoLoginGate.hasChecked = true;
    rememberLoginRef.current = loginForm;
    const { userName, password, selectedHost, remember } = loginForm;

    const options: Omit<WebsocketTypes.LoginConnectOptions, 'reason'> = {
      ...getHostPort(selectedHost),
      userName,
      password,
    };

    if (remember && !password) {
      options.hashedPassword = selectedHost.hashedPassword;
    }

    registrationAttempt.close();
    activationAttempt.close();
    loginAttempt.started(getHostKey(selectedHost));
    webClient.request.authentication.login(options);
  }, [webClient]);

  const [submitButtonDisabled, resetSubmitButton, handleLogin] = useFireOnce(onSubmitLogin);

  useReduxEffect(() => {
    resetSubmitButton();
    loginAttempt.failed();
  }, [server.Types.CONNECTION_FAILED, server.Types.LOGIN_FAILED, server.Actions.connectUnreachable.type], []);

  useReduxEffect<{ options: WebsocketTypes.LoginSuccessContext }>(({ payload: { options } }) => {
    const loginForm = rememberLoginRef.current;
    // A guest login leaves any saved credentials for this server alone.
    if (loginForm && 'remember' in loginForm && !loginForm.guest) {
      persistLoginCredentials(options.hashedPassword, loginForm, knownHosts.update);
    }
    rememberLoginRef.current = null;
    loginAttempt.succeeded();
    registrationAttempt.close();
    activationAttempt.close();
  }, server.Types.LOGIN_SUCCESSFUL, []);

  useAutoLogin(handleLogin, connectionAttemptMade);

  const showDescription = () => {
    return Boolean(!isConnected && description?.length);
  };

  const handleRegistrationDialogSubmit = (registerForm: RegisterFormValues) => {
    rememberLoginRef.current = registerForm;
    registrationAttempt.submitted(registerForm);
    const { userName, password, email, country, selectedHost } = registerForm;

    webClient.request.authentication.register({
      ...getHostPort(selectedHost),
      userName,
      password,
      email: email ?? '',
      country: country.toLowerCase(),
      // Protocol still carries a real-name field; this client never collects one.
      realName: '',
    });
  };

  const handleAccountActivationDialogSubmit = ({ token }: { token: string }) => {
    const { pending, password } = activationAttempt.get();
    if (!pending) {
      return;
    }
    activationAttempt.submitted();
    webClient.request.authentication.activateAccount({
      host: pending.host,
      port: pending.port,
      userName: pending.userName,
      token,
      password,
    });
  };

  const handleResendActivation = () => {
    const { pending, resend } = activationAttempt.get();
    if (!pending || resend.status === 'sending' || Date.now() < resend.cooldownUntil) {
      return;
    }
    activationAttempt.resendStarted();
    webClient.request.authentication.resendActivation({
      host: pending.host,
      port: pending.port,
      userNameOrEmail: pending.userName,
    });
  };

  useReduxEffect(() => {
    activationAttempt.resendSucceeded();
  }, server.Types.ACTIVATION_RESENT, []);

  useReduxEffect<{ responseCode?: number }>(({ payload }) => {
    activationAttempt.resendFailed(resendFailureOutcome(payload?.responseCode));
  }, server.Types.ACTIVATION_RESEND_FAILED, []);

  const handleRequestPasswordResetDialogSubmit = (form: RequestPasswordResetFormValues) => {
    const { userName, email, selectedHost } = form;
    const { host, port } = getHostPort(selectedHost);

    if (email) {
      webClient.request.authentication.resetPasswordChallenge({ userName, email, host, port });
    } else {
      setUserToResetPassword(userName);
      webClient.request.authentication.resetPasswordRequest({ userName, host, port });
    }
  };

  const handleResetPasswordDialogSubmit = ({
    userName,
    token,
    newPassword,
    selectedHost,
  }: ResetPasswordFormValues) => {
    const { host, port } = getHostPort(selectedHost);
    webClient.request.authentication.resetPassword({ userName, token, newPassword, host, port });
  };

  const skipTokenRequest = (userName: string) => {
    setUserToResetPassword(userName);

    setDialogState((s) => ({
      ...s,
      passwordResetRequestDialog: false,
      resetPasswordDialog: true,
    }));
  };

  return {
    description,
    passwordChangeRequired,
    loginFailed,
    isConnected,
    registrationDisabled,
    registrationRequired,
    offerRegistration: refusedForRegistration && !registrationDisabled,
    dialogState,
    userToResetPassword,
    submitButtonDisabled,
    handleLogin,
    showDescription,
    handleRegistrationDialogSubmit,
    handleAccountActivationDialogSubmit,
    handleResendActivation,
    activationResend: activation.resend,
    handleRequestPasswordResetDialogSubmit,
    handleResetPasswordDialogSubmit,
    skipTokenRequest,
    closeRequestPasswordResetDialog,
    openRequestPasswordResetDialog,
    closeResetPasswordDialog,
    closeRegistrationDialog,
    openRegistrationDialog,
    closeActivateAccountDialog,
  };
}
