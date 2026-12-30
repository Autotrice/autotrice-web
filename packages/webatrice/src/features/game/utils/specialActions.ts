import type { TFunction } from 'i18next';
import { Command_MoveCard_Intent } from '@autotrice/sockatrice/generated';

import type { ContextMenuItem } from '../components/context-menus/ContextMenu/ContextMenu';

/** The special actions that are a card move: the client names them, the server checks and pays for them. */
export type SpecialAction = 'foretell' | 'plot' | 'plotTop' | 'companion';

/** `notNow`: the card has the action, but the turn, phase or stack doesn't allow it. */
export type SpecialActionOffer = 'hidden' | 'notNow' | 'ready';

/** The card facts a special action is read from. */
export interface SpecialActionCard {
  typeLine?: string;
  text?: string;
  faces?: readonly { text?: string }[];
}

export interface SpecialActionTiming {
  ownTurn: boolean;
  mainPhase: boolean;
  stackEmpty: boolean;
}

const KEYWORD_LINE = {
  foretell: /^\s*Foretell\b/m,
  plot: /^\s*Plot\b/m,
  companion: /^\s*Companion\b/m,
};
const GRANTS_FORETELL = /cards? in your hand[^.\n]*\b(?:has|have) foretell\b/i;
const FORETELL_ANY_TURN = /\bforetell[^.\n]*any player's turn/i;
const PLOT_FROM_LIBRARY = /\bplot [^.\n]*from the top of your library/i;

/** True for the intents the server may refuse; a cast or a plain move is never refused for its intent. */
export function isSpecialActionIntent(intent: Command_MoveCard_Intent | undefined): boolean {
  return intent === Command_MoveCard_Intent.FORETELL
    || intent === Command_MoveCard_Intent.PLOT
    || intent === Command_MoveCard_Intent.COMPANION;
}

export function rulesTextOf(card: SpecialActionCard | undefined): string {
  return card?.text ?? card?.faces?.map((face) => face.text ?? '').join('\n') ?? '';
}

/**
 * Whether @p action is offered for @p card, as far as the client can tell from the printed text of the card and of
 * the player's own permanents (@p boardTexts) and from the turn. The server has the last word.
 */
export function specialActionOffer(
  action: SpecialAction,
  card: SpecialActionCard | undefined,
  boardTexts: readonly string[],
  { ownTurn, mainPhase, stackEmpty }: SpecialActionTiming,
): SpecialActionOffer {
  const boardHas = (pattern: RegExp) => boardTexts.some((text) => pattern.test(text));
  const text = rulesTextOf(card);
  if (action === 'foretell') {
    const granted = !!card?.typeLine && !/\bLand\b/.test(card.typeLine.split('//')[0]) && boardHas(GRANTS_FORETELL);
    if (!KEYWORD_LINE.foretell.test(text) && !granted) {
      return 'hidden';
    }
    return ownTurn || boardHas(FORETELL_ANY_TURN) ? 'ready' : 'notNow';
  }
  const applies = action === 'plotTop' ? boardHas(PLOT_FROM_LIBRARY) : KEYWORD_LINE[action].test(text);
  if (!applies) {
    return 'hidden';
  }
  return ownTurn && mainPhase && stackEmpty ? 'ready' : 'notNow';
}

/** The menu entry of a special action: none when it doesn't apply, disabled with the reason when it can't be used now. */
export function specialActionItem(
  t: TFunction,
  action: SpecialAction,
  offer: SpecialActionOffer,
  onClick: () => void,
): ContextMenuItem[] {
  if (offer === 'hidden') {
    return [];
  }
  const label = {
    foretell: t('CardMenu.foretell'),
    plot: t('CardMenu.plot'),
    plotTop: t('CardMenu.plotTop'),
    companion: t('CardMenu.companion'),
  }[action];
  return offer === 'ready'
    ? [{ label, onClick }]
    : [{ label, disabled: true, disabledReason: t(action === 'foretell' ? 'CardMenu.onlyYourTurn' : 'CardMenu.onlyYourMainPhase') }];
}
