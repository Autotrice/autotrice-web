import { create, getExtension } from '@bufbuild/protobuf';
import type { MessageInitShape } from '@bufbuild/protobuf';
import {
  Command_Login_ext,
  Command_LoginSchema,
  Response_Login_ext,
  Response_ResponseCode,
  ServerInfo_User_UserLevelFlag,
  type LoginParams,
} from '../../generated';

import { CommandFailure } from '../../services/command-options';
import { StatusEnum } from '../../types/StatusEnum';
import { WebClient } from '../../WebClient';
import type { ConnectTarget } from '../../types/WebClientConfig';
import type { UsernameRules } from '../../types/UsernameRules';
import { parseUsernameRules } from '../../utils/usernameRules';
import { updateReconnectLoginUser } from '../../utils/connectionState';
import {
  disconnect,
  listUsers,
  listRooms,
  updateStatus,
} from './';

export function login(options: ConnectTarget & LoginParams, password?: string): void {
  const { userName, hashedPassword } = options;

  const { clientConfig } = WebClient.instance;
  const loginConfig: MessageInitShape<typeof Command_LoginSchema> = {
    ...clientConfig,
    clientfeatures: [...clientConfig.clientfeatures],
    clientid: 'webatrice',
    userName,
    ...(hashedPassword
      ? { hashedPassword }
      : { password }),
  };

  const onLoginError = (responseCode: number, message: string, extra?: () => void, usernameRules?: UsernameRules | null) => {
    updateStatus(StatusEnum.DISCONNECTED, message);
    extra?.();
    if (usernameRules) {
      WebClient.instance.response.session.loginFailed(responseCode, usernameRules);
    } else {
      WebClient.instance.response.session.loginFailed(responseCode);
    }
    disconnect();
  };

  const rejectWith = (message: string, extra?: () => void) =>
    (raw: { responseCode: number }) => onLoginError(raw.responseCode, message, extra);

  WebClient.instance.protobuf.sendSessionCommand(Command_Login_ext, create(Command_LoginSchema, loginConfig), {
    responseExt: Response_Login_ext,
    onSuccess: (resp) => {
      const { buddyList, ignoreList, userInfo, missingFeatures } = resp;
      // Guests have no server deck storage; their decks live in clientOptions.localDeckStorage when supplied.
      // Without user info we can't tell, so keep server storage rather than show a registered user an empty list.
      WebClient.instance.localDecksActive = userInfo != null
        && (userInfo.userLevel & ServerInfo_User_UserLevelFlag.IsRegistered) === 0;

      WebClient.instance.response.session.updateBuddyList(buddyList);
      WebClient.instance.response.session.updateIgnoreList(ignoreList);
      WebClient.instance.response.session.updateUser(userInfo);
      if (userInfo?.name) {
        updateReconnectLoginUser(userInfo.name, loginConfig.hashedPassword);
      }
      WebClient.instance.response.session.loginSuccessful({
        hashedPassword: loginConfig.hashedPassword,
        missingFeatures,
      });

      listUsers();
      listRooms();

      updateStatus(StatusEnum.LOGGED_IN, 'Logged in.');
    },
    onResponseCode: {
      [Response_ResponseCode.RespClientUpdateRequired]: rejectWith('Login failed: missing features'),
      [Response_ResponseCode.RespWrongPassword]: rejectWith('Login failed: incorrect username or password'),
      // Servatrice packs its username policy into denied_reason_str so the client can say what to change.
      [Response_ResponseCode.RespUsernameInvalid]: (raw) => onLoginError(
        raw.responseCode,
        'Login failed: invalid username',
        undefined,
        parseUsernameRules(getExtension(raw, Response_Login_ext).deniedReasonStr),
      ),
      [Response_ResponseCode.RespWouldOverwriteOldSession]: rejectWith('Login failed: duplicated user session'),
      [Response_ResponseCode.RespUserIsBanned]: rejectWith('Login failed: banned user'),
      [Response_ResponseCode.RespAccountDisabled]: rejectWith('Login failed: account disabled'),
      [Response_ResponseCode.RespRegistrationRequired]: rejectWith('Login failed: registration required'),
      [Response_ResponseCode.RespClientIdRequired]: rejectWith('Login failed: missing client ID'),
      [Response_ResponseCode.RespContextError]: rejectWith('Login failed: server error'),
      [Response_ResponseCode.RespPasswordChangeRequired]: rejectWith('Login failed: password change required'),
      [Response_ResponseCode.RespServerFull]: rejectWith('Login failed: server is full'),
      [Response_ResponseCode.RespAccountNotActivated]: rejectWith('Login failed: account not activated',
        () => {
          WebClient.instance.response.session.accountAwaitingActivation({
            host: options.host,
            port: options.port,
            userName: options.userName,
          });
        }
      ),
    },
    onError: (responseCode, _raw, failure) => {
      if (failure === CommandFailure.Disconnected) {
        WebClient.instance.response.session.loginFailed(responseCode);
        return;
      }
      onLoginError(responseCode, failure === CommandFailure.Timeout
        ? 'Login failed: the server did not respond'
        : `Login failed: unknown error: ${responseCode}`);
    },
  });
}
