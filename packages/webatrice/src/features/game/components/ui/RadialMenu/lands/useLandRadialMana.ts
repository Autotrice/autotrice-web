import { useCallback, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import type { BattlefieldCardViewModel } from '../../PlayerBoard/playerBoard.types';
import type { LandManaPick, ManaChoiceBatch } from '../../PlayerBoard/useLandTapMana';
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
  /** `useLandTapMana().paidManaApart`: abilities that cost mana are ability chips, not colours here. */
  paidManaApart?: boolean;
  /** `useLandTapMana().serverTaps`. */
  serverTaps?: boolean;
  /** `useLandTapMana().tapForPick`: taps for the pick, returning the ids the server taps. */
  tapForPick: (card: BattlefieldCardViewModel, pick: LandManaPick) => readonly string[];
  /**
   * `useLandTapMana().tapForChoice`: taps without a pick so another selected multi-colour source asks its own colour
   * (grouped by `batch` for the same-for-all shortcut), returning the ids the server taps.
   */
  tapForChoice: (card: BattlefieldCardViewModel, batch?: ManaChoiceBatch) => readonly string[];
  /** Taps cards by hand (the ordinary setTapped), for the ones the server does not tap. */
  tapByHand: (cardIds: number[]) => void;
  /**
   * This seat's other untapped cards selected together with this one: a pick also taps those whose only mana is the
   * picked colour for free, and asks each other multi-colour source its own colour.
   */
  othersSelectedWith: (card: BattlefieldCardViewModel) => readonly BattlefieldCardViewModel[];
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
  paidManaApart,
  serverTaps,
  tapForPick,
  tapForChoice,
  tapByHand,
  othersSelectedWith,
}: UseLandRadialManaArgs): LandRadialMana {
  const { t } = useTranslation();
  const helpfulColors = usePayCostHelpfulColors();
  const batchId = useRef(0);

  const provider = useCallback(
    (card: BattlefieldCardViewModel) =>
      landManaRadialOptions(card, { canAct, manaChoicePending, landManaContext, paidManaApart, serverTaps, helpfulColors, t }),
    [canAct, manaChoicePending, landManaContext, paidManaApart, serverTaps, helpfulColors, t],
  );

  const sole = useCallback(
    (card: BattlefieldCardViewModel) =>
      soleManaOption(card, { canAct, manaChoicePending, landManaContext, paidManaApart, serverTaps, helpfulColors, t }),
    [canAct, manaChoicePending, landManaContext, paidManaApart, serverTaps, helpfulColors, t],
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
      if (!pick || !canAct || card.tapped || option.disabled) {
        return;
      }
      const tapPicked = (picked: BattlefieldCardViewModel, its: LandManaPick) => {
        if (!tapForPick(picked, its).includes(picked.id)) {
          tapByHand([Number(picked.id)]);
        }
      };
      const tapForOwnChoice = (picked: BattlefieldCardViewModel, batch?: ManaChoiceBatch) => {
        if (!tapForChoice(picked, batch).includes(picked.id)) {
          tapByHand([Number(picked.id)]);
        }
      };
      // The group as it was when picked: a tap may change the selection.
      const others = othersSelectedWith(card);
      const picked = option as LandManaRadialOption;
      tapPicked(card, pick);
      // Another selected source reuses the pick only when that is its only free colour; each source with a choice of
      // its own is tapped to ask its own colour instead of being forced to the picked one.
      const actions: ({ kind: 'pick'; other: BattlefieldCardViewModel; match: LandManaPick }
        | { kind: 'choice'; other: BattlefieldCardViewModel; options: LandManaRadialOption[] })[] = [];
      for (const other of others) {
        const options = provider(other) as LandManaRadialOption[] | null;
        if (options) {
          actions.push({ kind: 'choice', other, options });
          continue;
        }
        const only = sole(other) as LandManaRadialOption | null;
        if (!only) {
          continue;
        }
        const match = matchingManaPick(other, [only], picked, other.name === card.name, landManaContext);
        if (match) {
          actions.push({ kind: 'pick', other, match });
        }
      }
      // The plain single-colour choices of this group share one batch, so the pop-out can offer the picked colour (or
      // the last one chosen) for all of them at once. Multi-step sources (filter, storage) ask their own steps.
      const plain = actions.filter((action): action is Extract<typeof action, { kind: 'choice' }> =>
        action.kind === 'choice' && action.options.every((o) => !o.next));
      const suggestedColor = !picked.makes && !pick.picks && pick.x === undefined ? pick.color : undefined;
      const batch: ManaChoiceBatch | undefined = suggestedColor && plain.length > 1
        ? { id: (batchId.current += 1), suggestedColor }
        : undefined;
      for (const action of actions) {
        if (action.kind === 'pick') {
          tapPicked(action.other, action.match);
        } else {
          tapForOwnChoice(action.other, batch && action.options.every((o) => !o.next) ? batch : undefined);
        }
      }
    },
    [canAct, provider, sole, tapForPick, tapForChoice, tapByHand, othersSelectedWith, landManaContext],
  );

  return useMemo(() => ({ provider, step, sole, onCommit }), [provider, step, sole, onCommit]);
}
