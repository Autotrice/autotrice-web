import { create } from '@bufbuild/protobuf';
import { Command_ResendActivation_ext, Command_ResendActivationSchema } from '../../generated';

import { StatusEnum } from '../../types/StatusEnum';
import type { ResendActivationConnectOptions } from '../../types/ConnectOptions';
import { WebClient } from '../../WebClient';
import { disconnect, updateStatus } from './';

/**
 * Asks for the activation e-mail again. The server answers OK whether or not the account exists (so it can't be
 * used to probe for names), RespTooManyRequests when this address asked too often, and RespFunctionNotAllowed
 * when it doesn't require e-mail activation.
 */
export function resendActivation(options: ResendActivationConnectOptions): void {
  WebClient.instance.protobuf.sendSessionCommand(Command_ResendActivation_ext, create(Command_ResendActivationSchema, {
    clientid: WebClient.instance.clientConfig.clientid,
    userNameOrEmail: options.userNameOrEmail,
  }), {
    onSuccess: () => {
      updateStatus(StatusEnum.DISCONNECTED, null);
      WebClient.instance.response.session.activationResent();
      disconnect();
    },
    onError: (responseCode) => {
      updateStatus(StatusEnum.DISCONNECTED, null);
      WebClient.instance.response.session.activationResendFailed(responseCode);
      disconnect();
    },
  });
}
