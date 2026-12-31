import { create } from '@bufbuild/protobuf';
import { Command_MoveCard_Intent, Command_MoveCardSchema, type Command_MoveCard, type MoveCardParams } from '../../generated';
import { ZoneName } from '../../zoneNames';

/**
 * The Command_MoveCard every move command sends. A card put onto the stack from anywhere but the stack or the
 * battlefield is a spell being cast, as in desktop's PlayerActions::moveCards, so it says so. Any other move sends
 * no intent unless the caller names one (Foretell, Plot, taking the companion, a commander played straight onto the
 * battlefield). A server without the field ignores it.
 */
export function moveCardMessage(params: MoveCardParams): Command_MoveCard {
  const message = create(Command_MoveCardSchema, params);
  if (
    params.intent === undefined
    && params.targetZone === ZoneName.STACK
    && params.startZone !== ZoneName.STACK
    && params.startZone !== ZoneName.TABLE
  ) {
    message.intent = Command_MoveCard_Intent.CAST;
  }
  return message;
}
