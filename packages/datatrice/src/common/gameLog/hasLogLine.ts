import { CardAttribute } from '@autotrice/sockatrice/generated';

import type { LogDescriptor } from '../../types/gameLog';

/**
 * Whether formatLogDescriptor makes a line for this event, without formatting it.
 * Only the kinds listed here can render nothing.
 */
export function hasLogLine(entry: LogDescriptor): boolean {
  switch (entry.kind) {
    case 'cardAttrChanged':
      switch (entry.params.attribute as CardAttribute) {
        case CardAttribute.AttrTapped:
        case CardAttribute.AttrPT:
        case CardAttribute.AttrAnnotation:
        case CardAttribute.AttrDoesntUntap:
        case CardAttribute.AttrDamage:
          return true;
        case CardAttribute.AttrAttacking:
          return entry.params.value === '1';
        default:
          return false;
      }
    case 'cardsRevealed': {
      const { mode, count } = entry.params;
      return mode === 'zone' || mode === 'cards' || (mode === 'top' && count > 0);
    }
    default:
      return true;
  }
}
