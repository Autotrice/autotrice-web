import { useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';

import type { BattlefieldCardViewModel } from '../../PlayerBoard/playerBoard.types';
import type { LandManaPick } from '../../PlayerBoard/useLandTapMana';
import type { LandManaContext } from '../../SeatCard/manaIndicators';
import type { RadialCommitResult, RadialOption, RadialStep } from '../radialMenu.types';
import {
  landManaPickOf,
  landManaRadialCaption,
  landManaRadialOptions,
  matchingManaPick,
  soleManaOption,
  type LandManaRadialOption,
} from './landManaOptions';
import { usePayCostHelpfulColors } from './payCostColors';

export interface UseLandRadialManaArgs {
  /** The seat is the local player's and they may act. */
  canAct: boolean;
  /** A mana choice is waiting in its pop-out (`pendingManaChoiceCount > 0`): the menu stays closed until it is answered. */
  manaChoicePending: boolean;
  landManaContext: LandManaContext;
  /** `useLandTapMana().tapForPick`: taps for the pick, returning the ids the server taps. */
  tapForPick: (card: BattlefieldCardViewModel, pick: LandManaPick) => readonly string[];
  /** Taps cards by hand (the ordinary setTapped), for the ones the server does not tap. */
  tapByHand: (cardIds: number[]) => void;
  /** The other untapped cards selected together with this one: a pick taps them too, as a click on any selected card does. */
  othersSelectedWith: (card: BattlefieldCardViewModel) => readonly BattlefieldCardViewModel[];
  /** Taps several cards without a pick; what they need to know is asked afterwards. */
  tapTogether: (cards: readonly BattlefieldCardViewModel[]) => void;
}

/** What a seat hands the radial menu for mana sources: `useRadialMenu({ ...landRadialMana })`. */
export interface LandRadialMana {
  /** The options for a card, or null when it has no menu. */
  provider: (card: BattlefieldCardViewModel) => RadialOption[] | null;
  /** The same, with the caption of the first step when its options all ask the same question. */
  step: (card: BattlefieldCardViewModel) => RadialStep | null;
  /** What a tap gives when there is nothing to pick (`soleManaOption`), for the Tap option of the ability pop-out. */
  sole: (card: BattlefieldCardViewModel) => RadialOption | null;
  /** A pick that needs more answers returns the next step; the last answer taps the card. */
  onCommit: (card: BattlefieldCardViewModel, option: RadialOption) => RadialCommitResult;
}

/**
 * The lands provider and its commit, ready for the radial menu: the orbs come from `landManaRadialOptions` (dimmed
 * against the open pay-cost panel), and a pick taps the card through `tapForPick`, the dock's own path, so cost
 * payment, logging and undo work unchanged. The second mana of a filter land and the X of a storage land are asked as
 * further steps of the pop-out, so nothing is sent until the last is answered. A sacrifice or spend choice is the
 * server's to offer once the tap is sent, so it is asked in the pop-out then.
 */
export function useLandRadialMana({
  canAct,
  manaChoicePending,
  landManaContext,
  tapForPick,
  tapByHand,
  othersSelectedWith,
  tapTogether,
}: UseLandRadialManaArgs): LandRadialMana {
  const { t } = useTranslation();
  const helpfulColors = usePayCostHelpfulColors();

  const provider = useCallback(
    (card: BattlefieldCardViewModel) => landManaRadialOptions(card, { canAct, manaChoicePending, landManaContext, helpfulColors, t }),
    [canAct, manaChoicePending, landManaContext, helpfulColors, t],
  );

  const sole = useCallback(
    (card: BattlefieldCardViewModel) => soleManaOption(card, { canAct, manaChoicePending, landManaContext, helpfulColors, t }),
    [canAct, manaChoicePending, landManaContext, helpfulColors, t],
  );

  const step = useCallback(
    (card: BattlefieldCardViewModel): RadialStep | null => {
      const options = provider(card) as LandManaRadialOption[] | null;
      if (!options) {
        return null;
      }
      const caption = landManaRadialCaption(options);
      return caption ? { options, caption } : { options };
    },
    [provider],
  );

  const onCommit = useCallback(
    (card: BattlefieldCardViewModel, option: RadialOption): RadialCommitResult => {
      const next = (option as LandManaRadialOption).next;
      if (next) {
        return next();
      }
      const pick = landManaPickOf(option);
      if (!pick || !canAct || card.tapped) {
        return;
      }
      const tapPicked = (picked: BattlefieldCardViewModel, its: LandManaPick) => {
        if (!tapForPick(picked, its).includes(picked.id)) {
          tapByHand([Number(picked.id)]);
        }
      };
      // The group as it was when picked: a tap may change the selection.
      const others = othersSelectedWith(card);
      tapPicked(card, pick);
      // The rest of the selection makes the same mana where it can.
      const unanswered: BattlefieldCardViewModel[] = [];
      for (const other of others) {
        const match = matchingManaPick(provider(other) as LandManaRadialOption[] | null, option.id, pick, other.name === card.name);
        if (match) {
          tapPicked(other, match);
        } else {
          unanswered.push(other);
        }
      }
      if (unanswered.length > 0) {
        tapTogether(unanswered);
      }
    },
    [canAct, provider, tapForPick, tapByHand, othersSelectedWith, tapTogether],
  );

  return useMemo(() => ({ provider, step, sole, onCommit }), [provider, step, sole, onCommit]);
}
