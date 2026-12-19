import { useCallback, useMemo, useState } from 'react';
import { games } from '@autotrice/data';
import { useAppSelector } from '@app/store';
import { usePreference } from '@app/hooks';

import { resolveSagaInfo, type SagaTransformTarget } from '../SeatCard/sagaRules';
import type { BattlefieldCardViewModel, PlayerCardCommands } from './playerBoard.types';
import type { SeatCardMeta } from './useSeatCardMetadata';

export interface SagaTransformOffer {
  cardId: string;
  cardName: string;
  target: SagaTransformTarget;
}

interface Args {
  isSelf: boolean;
  automateCardEffects: boolean;
  gameId: number | undefined;
  playerId: number;
  battlefieldCards: readonly BattlefieldCardViewModel[];
  cardMetaByName: ReadonlyMap<string, SeatCardMeta>;
  cardCommands: PlayerCardCommands;
}

/**
 * The Saga step the server leaves to the player: transforming a double-faced Saga once the server says it is
 * finished. Chapters, lore counters, the Read ahead starting-chapter offer and the sacrifice notice come from the
 * server. Nothing is offered when automation is off.
 */
export function useSagaOffers({
  isSelf, automateCardEffects, gameId, playerId, battlefieldCards, cardMetaByName, cardCommands,
}: Args) {
  const annotateTokens = usePreference('annotateTokens');
  const sacrifices = useAppSelector((state) =>
    gameId != null ? games.Selectors.getSagaSacrifices(state, gameId) : [],
  );
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(new Set());

  const own = useMemo(
    () => battlefieldCards.filter((c) => c.ownerPlayerId == null || c.ownerPlayerId === playerId),
    [battlefieldCards, playerId],
  );

  const transforms = useMemo<SagaTransformOffer[]>(() => {
    if (!isSelf || !automateCardEffects) {
      return [];
    }
    const out: SagaTransformOffer[] = [];
    for (const offer of sacrifices) {
      const id = String(offer.cardId);
      const card = own.find((c) => c.id === id);
      const target = card ? resolveSagaInfo(card, cardMetaByName.get(card.name))?.transformTarget : undefined;
      if (card && target && !dismissed.has(id)) {
        out.push({ cardId: id, cardName: card.name, target });
      }
    }
    return out;
  }, [isSelf, automateCardEffects, sacrifices, own, cardMetaByName, dismissed]);

  const transform = useCallback((offer: SagaTransformOffer) => {
    const numericId = Number(offer.cardId);
    if (Number.isFinite(numericId)) {
      void cardCommands.createToken({
        name: offer.target.name,
        color: offer.target.color,
        pt: offer.target.pt,
        annotation: annotateTokens ? (offer.target.text ?? '') : '',
        destroyOnZoneChange: false,
        faceDown: false,
        targetCardId: numericId,
        targetMode: 'transform_into',
      });
    }
    setDismissed((prev) => new Set(prev).add(offer.cardId));
  }, [cardCommands, annotateTokens]);

  return {
    transforms,
    transform,
  };
}
