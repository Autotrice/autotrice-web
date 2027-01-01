import { useCallback } from 'react';

import { ZoneName } from '@autotrice/sockatrice';

import type { BattlefieldCardViewModel } from './playerBoard.types';
import { useRadialGestureContext } from '../RadialMenu/activation/RadialGestureContext';
import { decideTapRoute } from './tapDecision';

interface UseTapDecisionArgs {
  playerId: number;
  /** The seat is the local player's own and not read-only. */
  canDecide: boolean;
  /** Taps lands (and other mana sources); returns the ids it handled. */
  onLandTapCards: (cards: readonly BattlefieldCardViewModel[]) => readonly string[];
  /** Activates the tap ability of the cards not handled as mana sources. */
  onTapActivatedAbilityCards: (cards: readonly BattlefieldCardViewModel[], handled: ReadonlySet<string>) => void;
  setTapped: (cardIds: number[], tapped: boolean) => void;
}

/**
 * The one decision point for tapping an untapped card, whichever entry point asked (click, shortcut, context menu,
 * action bars, selection bar). One card with something to choose opens the same menu a click opens and is not
 * tapped until a pick (the returned id marks it handled, so the caller sends nothing). Several cards tap together
 * and are asked afterwards, one pop-out each. With automation off the same decision runs: a land with several
 * colours asks first whichever way it is tapped, as the click always did.
 */
export function useTapDecision({
  playerId,
  canDecide,
  onLandTapCards,
  onTapActivatedAbilityCards,
  setTapped,
}: UseTapDecisionArgs) {
  const radialGestures = useRadialGestureContext();

  const onTapCards = useCallback(
    (tappedCards: readonly BattlefieldCardViewModel[]): readonly string[] => {
      const route = decideTapRoute({
        menuTap: !!radialGestures?.isMenuTap(),
        canAsk: !!radialGestures && canDecide,
        cards: tappedCards,
      });
      if (route.kind === 'menuPick') {
        return onLandTapCards(tappedCards);
      }
      if (radialGestures && route.kind === 'offer') {
        const { card: only, cardId: id } = route;
        const tapNow = () => {
          const handled = new Set(onLandTapCards([only]));
          if (!handled.has(only.id)) {
            setTapped([id], true);
          }
        };
        if (radialGestures.requestTap({ playerId, zone: ZoneName.TABLE, cardId: id }, tapNow)) {
          return [only.id];
        }
      }
      const byServer = onLandTapCards(tappedCards);
      onTapActivatedAbilityCards(tappedCards, new Set(byServer));
      return byServer;
    },
    [onLandTapCards, onTapActivatedAbilityCards, radialGestures, canDecide, playerId, setTapped],
  );

  /** Untapping a card closes the pop-out a tap opened on it. */
  const onUntapCards = useCallback(
    (untappedCards: readonly BattlefieldCardViewModel[]): void => {
      if (!radialGestures || !canDecide) {
        return;
      }
      for (const c of untappedCards) {
        const id = Number(c.id);
        if (Number.isFinite(id)) {
          radialGestures.closeOwnMenu({ playerId, zone: ZoneName.TABLE, cardId: id });
        }
      }
    },
    [radialGestures, canDecide, playerId],
  );

  return { onTapCards, onUntapCards };
}
