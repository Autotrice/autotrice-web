// The tap decision as pure functions: which way a tap goes, and what tapping a card the radial layer knows does.
// No React and no DOM; useTapDecision and useRadialTap act on the answers.
import { mayHaveActivatedAbility, mayHaveTapAbility } from '../RadialMenu/abilities/activatedAbilityText';
import { noTapChoice } from '../RadialMenu/activation/radialGestureDom';
import type { RadialCardRef, ResolvedRadialSource } from '../RadialMenu/activation/radialSources';
import type { BattlefieldCardViewModel } from './playerBoard.types';
import type { SeatCardMeta } from './useSeatCardMetadata';

export type TapRoute =
  /** The menu's own Tap chip (or its fallback): the plain tap the player chose, asking nothing more. */
  | { kind: 'menuPick' }
  /** One untapped card the player may decide about: the radial layer is asked first. */
  | { kind: 'offer'; card: BattlefieldCardViewModel; cardId: number }
  /** Everything else taps at once: mana sources, then tap abilities. */
  | { kind: 'direct' };

export interface TapRouteInput {
  /** The tap comes from the open menu itself. */
  menuTap: boolean;
  /** There is a radial layer, and the seat is the local player's own and not read-only. */
  canAsk: boolean;
  cards: readonly BattlefieldCardViewModel[];
}

export function decideTapRoute({ menuTap, canAsk, cards }: TapRouteInput): TapRoute {
  if (menuTap) {
    return { kind: 'menuPick' };
  }
  const [card] = cards;
  const cardId = card ? Number(card.id) : NaN;
  if (canAsk && cards.length === 1 && Number.isFinite(cardId) && !card.tapped && !card.faceDown) {
    return { kind: 'offer', card, cardId };
  }
  return { kind: 'direct' };
}

export type CardTap =
  /** Nothing to choose: the card is tapped. */
  | 'tap'
  /** Its one option is taken without a menu. */
  | 'commit'
  /** Its one option is disabled: nothing happens. */
  | 'inert'
  /** The player is asked. */
  | 'menu';

/**
 * What tapping a card does with what the radial sources offer for it. `click` is a click on the card; `request` is every
 * other way of tapping (double-click, shortcut, context menu, action bars), which also taps at once when nothing on
 * offer is a choice about tapping.
 */
export function decideCardTap(card: RadialCardRef, resolved: ResolvedRadialSource | null, via: 'click' | 'request'): CardTap {
  if (!resolved) {
    return 'tap';
  }
  if (via === 'request' && noTapChoice(card, resolved)
    && (resolved.deferred ? resolved.deferred.asksOnTap?.(card) === false : resolved.primaryCount > 0)) {
    return 'tap';
  }
  const [only] = resolved.options;
  if (resolved.primaryCount === 1 && !resolved.source.confirmOption?.(only)) {
    return only.disabled ? 'inert' : 'commit';
  }
  return 'menu';
}

/**
 * Whether a click on the card opens an ability pop-out: its text reads like an activated ability, or it is untapped and
 * has mana abilities that cost mana. `listsPaidMana` is only asked when the text alone does not settle it.
 */
export function abilityPopOutApplies(
  card: BattlefieldCardViewModel,
  meta: SeatCardMeta | undefined,
  listsPaidMana: () => boolean,
): boolean {
  return !card.faceDown && (mayHaveActivatedAbility(meta) || (!card.tapped && listsPaidMana()));
}

/** Whether tapping the card may be a choice between that pop-out's abilities. */
export function abilityAsksOnTap(meta: SeatCardMeta | undefined, listsPaidMana: () => boolean): boolean {
  return mayHaveTapAbility(meta) || listsPaidMana();
}
