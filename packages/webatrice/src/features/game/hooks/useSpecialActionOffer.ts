import { games, Phase } from '@autotrice/data';
import { useAppSelector } from '@app/store';

import { useGameId } from '../components/ui/GameIdContext';
import {
  rulesTextOf,
  specialActionOffer,
  type SpecialAction,
  type SpecialActionCard,
  type SpecialActionOffer,
} from '../utils/specialActions';

export interface UseSpecialActionOfferArgs {
  /** The menu belongs to the local player, who may act. */
  enabled: boolean;
  battlefieldCards: readonly { name: string; faceDown?: boolean }[];
  cardMeta: (name: string) => SpecialActionCard | undefined;
}

/**
 * Whether Foretell, Plot, plotting the top card and taking the companion are offered to the local player now. Always
 * hidden in a game without automated card effects: the server then refuses them, and the card is moved by hand.
 */
export function useSpecialActionOffer({ enabled, battlefieldCards, cardMeta }: UseSpecialActionOfferArgs) {
  const gameId = useGameId();
  const available = useAppSelector((state) =>
    enabled && gameId != null && (games.Selectors.getGame(state, gameId)?.info.automateCardEffects ?? false));
  const ownTurn = useAppSelector((state) => {
    const localId = gameId == null ? undefined : games.Selectors.getLocalPlayerId(state, gameId);
    return localId != null && games.Selectors.getActivePlayerId(state, gameId!) === localId;
  });
  const mainPhase = useAppSelector((state) => {
    const phase = gameId == null ? undefined : games.Selectors.getActivePhase(state, gameId);
    return phase === Phase.FirstMain || phase === Phase.SecondMain;
  });
  const stackEmpty = useAppSelector((state) => gameId == null || games.Selectors.getStackOrder(state, gameId).length === 0);

  return (action: SpecialAction, cardName?: string): SpecialActionOffer => {
    if (!available) {
      return 'hidden';
    }
    const boardTexts = action === 'foretell' || action === 'plotTop'
      ? battlefieldCards.filter((c) => !c.faceDown).map((c) => rulesTextOf(cardMeta(c.name)))
      : [];
    return specialActionOffer(
      action, cardName === undefined ? undefined : cardMeta(cardName), boardTexts, { ownTurn, mainPhase, stackEmpty });
  };
}
