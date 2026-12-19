import { useCallback, useEffect, useRef, useState } from 'react';
import { ZoneName } from '@cockatrice/sockatrice';

import {
  PLUS_ONE_COUNTER_ID,
  appendCounterAnnotation,
  computeCardPTAfterDelta,
  computeProliferateUpdates,
  counterAbilitiesForCard,
  counterSpellKindForCard,
  isCounterCreature,
  opponentControlsMoreLands,
  type CounterAbilityId,
} from '../SeatCard/counterRules';
import type { LandSearchSpec } from '../SeatCard/landSearchRules';
import type {
  BattlefieldCardViewModel,
  OpponentBoardCardRef,
  PlayerCardCommands,
  PlayerCardViewModel,
  PlayerCounterCommands,
  PlayerZoneCommands,
} from './playerBoard.types';
import type { SeatCardMeta } from './useSeatCardMetadata';

export type CounterPrompt =
  | { kind: 'scholar_search'; sourceCardId: string }
  | { kind: 'proliferate'; stackCardId: string; sourceName: string }
  | { kind: 'ripples_phase_out'; stackCardId: string; candidateIds: readonly string[] };

export interface UseCounterManipulationArgs {
  isSelf: boolean;
  hydrated: boolean;
  playerId: number;
  battlefieldCards: readonly BattlefieldCardViewModel[];
  opponentBattlefieldCards?: readonly OpponentBoardCardRef[];
  stackCards?: readonly PlayerCardViewModel[];
  cardMetaByName: ReadonlyMap<string, SeatCardMeta>;
  counterCommands: PlayerCounterCommands;
  zoneCommands: PlayerZoneCommands;
  cardCommands: PlayerCardCommands;
  onStartLandSearch?: (spec: LandSearchSpec) => void;
  openZoneView?: (view: { playerId: number; zoneName: string; numberCards?: number }) => void;
  onSay?: (message: string) => void;
}

const EMPTY_LIST: readonly PlayerCardViewModel[] = [];
const EMPTY_OPPONENT_CARDS: readonly OpponentBoardCardRef[] = [];

export function useCounterManipulation({
  isSelf,
  hydrated,
  playerId,
  battlefieldCards,
  opponentBattlefieldCards = EMPTY_OPPONENT_CARDS,
  stackCards = EMPTY_LIST,
  cardMetaByName,
  counterCommands,
  zoneCommands,
  cardCommands,
  onStartLandSearch,
  openZoneView,
  onSay,
}: UseCounterManipulationArgs) {
  const [promptQueue, setPromptQueue] = useState<CounterPrompt[]>([]);

  const initializedRef = useRef(false);
  const seenStackIdsRef = useRef<Set<string>>(new Set());

  const ownCards = battlefieldCards.filter(
    (c) => c.ownerPlayerId == null || c.ownerPlayerId === playerId,
  );

  const enqueuePrompt = useCallback((prompt: CounterPrompt) => {
    setPromptQueue((prev) => {
      const promptId = 'sourceCardId' in prompt ? prompt.sourceCardId : prompt.stackCardId;
      const alreadyQueued = prev.some((p) => {
        const existingId = 'sourceCardId' in p ? p.sourceCardId : p.stackCardId;
        return p.kind === prompt.kind && existingId === promptId;
      });
      return alreadyQueued ? prev : [...prev, prompt];
    });
  }, []);

  const closeActivePrompt = useCallback(() => {
    setPromptQueue((prev) => prev.slice(1));
  }, []);

  const replaceActivePrompt = useCallback((next: CounterPrompt) => {
    setPromptQueue((prev) => (prev.length > 0 ? [next, ...prev.slice(1)] : [next]));
  }, []);

  // Offer the counter spells the server doesn't cover when they arrive on your stack.
  useEffect(() => {
    if (!isSelf || !hydrated) {
      return;
    }
    const liveStackIds = new Set(stackCards.map((c) => c.id));
    if (!initializedRef.current) {
      initializedRef.current = true;
      seenStackIdsRef.current = liveStackIds;
      return;
    }
    const arrived = stackCards.filter((sc) => !seenStackIdsRef.current.has(sc.id));
    seenStackIdsRef.current = liveStackIds;
    for (const sc of arrived) {
      if (counterSpellKindForCard(sc.name)) {
        enqueuePrompt({ kind: 'proliferate', stackCardId: sc.id, sourceName: sc.name });
      }
    }
  }, [isSelf, hydrated, stackCards, enqueuePrompt]);

  const tapCardIfNeeded = useCallback(
    (cardId: string) => {
      const numericId = Number(cardId);
      const card = ownCards.find((c) => c.id === cardId);
      if (Number.isFinite(numericId) && card && !card.tapped) {
        cardCommands.setTapped([numericId], true);
      }
    },
    [ownCards, cardCommands],
  );

  const adjustCardCounter = useCallback(
    (card: BattlefieldCardViewModel, counterId: number, delta: number) => {
      const numericId = Number(card.id);
      if (!Number.isFinite(numericId) || delta === 0) {
        return;
      }
      const existing = card.counters?.find((c) => c.id === counterId);
      const currentVal = existing?.value ?? 0;
      const nextVal = Math.max(0, currentVal + delta);
      const actualDelta = nextVal - currentVal;
      counterCommands.setCardCounters([{ cardId: numericId, counterId, value: nextVal }]);
      // Only adjust P/T client-side for unnamed legacy slot-1 counters; server-named +1/+1
      // counters (e.g. canonical id 100) are recomputed by the server's Layer 7c static engine.
      if (counterId === PLUS_ONE_COUNTER_ID && !existing?.counterType && actualDelta !== 0) {
        const meta = cardMetaByName.get(card.name);
        if (isCounterCreature(card, meta)) {
          cardCommands.setPT([
            { cardId: numericId, pt: computeCardPTAfterDelta(card, meta, actualDelta, actualDelta) },
          ]);
        }
      }
    },
    [cardMetaByName, counterCommands, cardCommands],
  );

  const onTapCards = useCallback(
    (tappedCards: readonly BattlefieldCardViewModel[]) => {
      if (!isSelf) {
        return;
      }
      for (const card of tappedCards) {
        if (!card.faceDown && counterAbilitiesForCard(card.name).some((a) => a.id === 'scholar_search')) {
          enqueuePrompt({ kind: 'scholar_search', sourceCardId: card.id });
        }
      }
    },
    [isSelf, enqueuePrompt],
  );

  const activateCounterAbility = useCallback(
    (card: BattlefieldCardViewModel, abilityId: CounterAbilityId) => {
      enqueuePrompt({ kind: abilityId, sourceCardId: card.id });
    },
    [enqueuePrompt],
  );

  const activateCounterSpell = useCallback(
    (stackCard: PlayerCardViewModel) => {
      if (counterSpellKindForCard(stackCard.name)) {
        enqueuePrompt({ kind: 'proliferate', stackCardId: stackCard.id, sourceName: stackCard.name });
      }
    },
    [enqueuePrompt],
  );

  // --- Interactive step handlers ---

  const pickScholarSearch = useCallback(
    (sourceCardId: string, targetCardId: string, counterId: number) => {
      const target = ownCards.find((c) => c.id === targetCardId);
      if (target) {
        tapCardIfNeeded(sourceCardId);
        adjustCardCounter(target, counterId, -1);
        if (onStartLandSearch) {
          const canEnterTapped = opponentControlsMoreLands(ownCards, opponentBattlefieldCards, cardMetaByName);
          const sourceName = ownCards.find((c) => c.id === sourceCardId)?.name ?? 'Scholar of New Horizons';
          onStartLandSearch({
            sourceName,
            subtypes: ['Plains'],
            basicOnly: false,
            toBattlefield: canEnterTapped ? 1 : 0,
            toHand: 1,
            entersTapped: true,
            ...(canEnterTapped ? { chooseDestination: true } : {}),
            lifeCost: 0,
            isFetchland: false,
          });
        } else {
          openZoneView?.({ playerId, zoneName: ZoneName.DECK });
          onSay?.(
            'Scholar of New Horizons: Searching for a Plains '
            + '(onto battlefield tapped if an opponent has more lands, else to hand), then shuffling.',
          );
        }
      }
      closeActivePrompt();
    },
    [
      ownCards,
      opponentBattlefieldCards,
      cardMetaByName,
      playerId,
      tapCardIfNeeded,
      adjustCardCounter,
      onStartLandSearch,
      openZoneView,
      onSay,
      closeActivePrompt,
    ],
  );

  const moveStackToGrave = useCallback(
    (stackCardId: string) => {
      const stackNum = Number(stackCardId);
      if (Number.isFinite(stackNum) && stackCards.some((sc) => sc.id === stackCardId)) {
        zoneCommands.moveCards(ZoneName.STACK, [stackNum], { zone: ZoneName.GRAVE });
      }
    },
    [stackCards, zoneCommands],
  );

  const confirmProliferate = useCallback(
    (stackCardId: string, sourceName: string, selectedCardIds: readonly string[]) => {
      const chosen = ownCards.filter((c) => selectedCardIds.includes(c.id));
      const { counterEntries, ptEntries, affectedCardIds } = computeProliferateUpdates(chosen, cardMetaByName);
      if (counterEntries.length > 0) {
        counterCommands.setCardCounters(counterEntries);
      }
      if (ptEntries.length > 0) {
        cardCommands.setPT(ptEntries);
      }
      onSay?.(`${sourceName}: Proliferated ${affectedCardIds.length} permanent(s).`);

      if (affectedCardIds.length > 0) {
        replaceActivePrompt({ kind: 'ripples_phase_out', stackCardId, candidateIds: affectedCardIds });
        return;
      }
      moveStackToGrave(stackCardId);
      closeActivePrompt();
    },
    [ownCards, cardMetaByName, counterCommands, cardCommands, onSay, replaceActivePrompt, moveStackToGrave, closeActivePrompt],
  );

  const confirmRipplesPhaseOut = useCallback(
    (stackCardId: string, selectedCardIds: readonly string[]) => {
      for (const id of selectedCardIds) {
        const card = ownCards.find((c) => c.id === id);
        const numericId = Number(id);
        if (card && Number.isFinite(numericId)) {
          cardCommands.setAnnotation(numericId, appendCounterAnnotation(card.annotation, 'Phased out'));
        }
      }
      if (selectedCardIds.length > 0) {
        onSay?.(`Ripples of Potential: Phased out ${selectedCardIds.length} permanent(s) until my next turn.`);
      }
      moveStackToGrave(stackCardId);
      closeActivePrompt();
    },
    [ownCards, cardCommands, onSay, moveStackToGrave, closeActivePrompt],
  );

  return {
    activePrompt: promptQueue[0] ?? null,
    pendingCount: promptQueue.length,
    ownCards,
    onTapCards,
    activateCounterAbility,
    activateCounterSpell,
    pickScholarSearch,
    confirmProliferate,
    confirmRipplesPhaseOut,
    dismissCounterPrompt: closeActivePrompt,
  };
}
