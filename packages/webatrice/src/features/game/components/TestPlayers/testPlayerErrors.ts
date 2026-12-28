import type { TFunction } from 'i18next';
import { Response_ResponseCode } from '@autotrice/sockatrice/generated';

/** What went wrong adding or removing a test player, from the server's response code. */
export function testPlayerErrorMessage(responseCode: number, t: TFunction): string {
  switch (responseCode) {
    case Response_ResponseCode.RespFunctionNotAllowed:
      return t('TestPlayers.error.notAllowed');
    case Response_ResponseCode.RespNameNotFound:
      return t('TestPlayers.error.deckNotFound');
    case Response_ResponseCode.RespUsernameInvalid:
      return t('TestPlayers.error.nameInvalid');
    case Response_ResponseCode.RespGameFull:
      return t('TestPlayers.error.gameFull');
    default:
      return t('TestPlayers.error.generic');
  }
}
