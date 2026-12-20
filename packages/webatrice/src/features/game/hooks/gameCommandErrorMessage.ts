import type { TFunction } from 'i18next';
import { Response_ResponseCode } from '@autotrice/sockatrice/generated';

/** Maps the server's response code for a refused game command to a short player-facing reason. */
export function gameCommandErrorMessage(t: TFunction, responseCode: number): string {
  switch (responseCode) {
    case Response_ResponseCode.RespContextError:
      return t('GameNoticeHost.commandRefused.context');
    case Response_ResponseCode.RespFunctionNotAllowed:
      return t('GameNoticeHost.commandRefused.notAllowed');
    case Response_ResponseCode.RespNameNotFound:
      return t('GameNoticeHost.commandRefused.notFound');
    case Response_ResponseCode.RespNotConnected:
      return t('GameNoticeHost.commandRefused.notConnected');
    default:
      return t('GameNoticeHost.commandRefused.generic', { code: responseCode });
  }
}
