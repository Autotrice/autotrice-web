import { useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';

import type { BattlefieldCardViewModel } from '../../PlayerBoard/playerBoard.types';
import type { LandManaPick } from '../../PlayerBoard/useLandTapMana';
import type { LandManaContext } from '../../SeatCard/manaIndicators';
import type { RadialOption, RadialOptionsProvider } from '../radialMenu.types';
import { landManaPickOf, landManaRadialOptions } from './landManaOptions';
import { usePayCostHelpfulColors } from './payCostColors';

export interface UseLandRadialManaArgs {
  /** The seat is the local player's and they may act. */
  canAct: boolean;
  /** A mana choice is waiting in the dock (`pendingManaChoiceCount > 0`): the menu stays closed until it is answered. */
  manaChoicePending: boolean;
  landManaContext: LandManaContext;
  /** `useLandTapMana().tapForPick`: taps for the pick, returning the ids the server taps. */
  tapForPick: (card: BattlefieldCardViewModel, pick: LandManaPick) => readonly string[];
  /** Taps cards by hand (the ordinary setTapped), for the ones the server does not tap. */
  tapByHand: (cardIds: number[]) => void;
}

/** What a seat hands the radial menu for mana sources: `useRadialMenu({ ...landRadialMana })`. */
export interface LandRadialMana {
  provider: RadialOptionsProvider<BattlefieldCardViewModel>;
  onCommit: (card: BattlefieldCardViewModel, option: RadialOption) => void;
}

/**
 * The lands provider and its commit, ready for the radial menu: the orbs come from `landManaRadialOptions` (dimmed
 * against the open pay-cost panel), and a pick taps the card through `tapForPick`, the dock's own path, so cost
 * payment, logging and undo work unchanged. X, sacrifice and spend follow-ups still go to the dock.
 */
export function useLandRadialMana({
  canAct,
  manaChoicePending,
  landManaContext,
  tapForPick,
  tapByHand,
}: UseLandRadialManaArgs): LandRadialMana {
  const { t } = useTranslation();
  const helpfulColors = usePayCostHelpfulColors();

  const provider = useCallback(
    (card: BattlefieldCardViewModel) => landManaRadialOptions(card, { canAct, manaChoicePending, landManaContext, helpfulColors, t }),
    [canAct, manaChoicePending, landManaContext, helpfulColors, t],
  );

  const onCommit = useCallback(
    (card: BattlefieldCardViewModel, option: RadialOption) => {
      const pick = landManaPickOf(option);
      if (!pick || !canAct || card.tapped) {
        return;
      }
      const byServer = tapForPick(card, pick);
      if (!byServer.includes(card.id)) {
        tapByHand([Number(card.id)]);
      }
    },
    [canAct, tapForPick, tapByHand],
  );

  return useMemo(() => ({ provider, onCommit }), [provider, onCommit]);
}
