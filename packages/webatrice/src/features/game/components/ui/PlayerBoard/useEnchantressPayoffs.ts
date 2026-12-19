import { useCallback, useEffect, useRef, useState } from 'react';

import { WUBRG_COLOR_NAME } from '../SeatCard/enchantressRules';
import type { WubrgColor } from '../SeatCard/manaIndicators';
import { isClientRuleCard } from '../SeatCard/clientCardRules';
import type {
  BattlefieldCardViewModel,
  PlayerCardCommands,
  PlayerTargetCommands,
} from './playerBoard.types';
import type { SeatCardMeta } from './useSeatCardMetadata';

export interface EnchantressPrompt {
  kind: 'utopia_sprawl_setup';
  sourceCardId: string;
}

export interface UseEnchantressPayoffsArgs {
  isSelf: boolean;
  hydrated: boolean;
  playerId: number;
  battlefieldCards: readonly BattlefieldCardViewModel[];
  cardMetaByName: ReadonlyMap<string, SeatCardMeta>;
  cardCommands: PlayerCardCommands;
  targetCommands?: PlayerTargetCommands;
  onSay?: (message: string) => void;
  /** Source card of the server prompt now open for the local player. A client prompt for the same card is dropped so one ask shows. */
  serverPromptCardName?: string | null;
}

export function useEnchantressPayoffs({
  isSelf,
  hydrated,
  playerId,
  battlefieldCards,
  cardMetaByName,
  cardCommands,
  targetCommands,
  onSay,
  serverPromptCardName,
}: UseEnchantressPayoffsArgs) {
  const [promptQueue, setPromptQueue] = useState<EnchantressPrompt[]>([]);

  const initializedRef = useRef(false);
  const seenBoardIdsRef = useRef<Set<string>>(new Set());

  const ownCards = battlefieldCards.filter(
    (c) => c.ownerPlayerId == null || c.ownerPlayerId === playerId,
  );

  // Offer Utopia Sprawl's setup when one enters.
  useEffect(() => {
    if (!isSelf || !hydrated) {
      return;
    }
    const currentOwn = battlefieldCards.filter(
      (c) => c.ownerPlayerId == null || c.ownerPlayerId === playerId,
    );
    const liveBoardIds = new Set(currentOwn.map((c) => c.id));
    if (!initializedRef.current) {
      initializedRef.current = true;
      seenBoardIdsRef.current = liveBoardIds;
      return;
    }
    for (const id of Array.from(seenBoardIdsRef.current)) {
      if (!liveBoardIds.has(id)) {
        seenBoardIdsRef.current.delete(id);
      }
    }

    const additions: EnchantressPrompt[] = [];
    for (const c of currentOwn) {
      if (seenBoardIdsRef.current.has(c.id) || (!c.faceDown && !cardMetaByName.has(c.name))) {
        continue;
      }
      seenBoardIdsRef.current.add(c.id);
      if (!c.faceDown && isClientRuleCard(c.name, 'utopia_sprawl_setup', 'utopia sprawl')) {
        additions.push({ kind: 'utopia_sprawl_setup', sourceCardId: c.id });
      }
    }
    if (additions.length > 0) {
      setPromptQueue((prev) => [...prev, ...additions]);
    }
  }, [isSelf, hydrated, playerId, battlefieldCards, cardMetaByName]);

  // The server prompt is the real ask (it blocks the resolve); a client prompt for the same card would be a second one.
  useEffect(() => {
    if (!serverPromptCardName) {
      return;
    }
    const duplicate = (p: EnchantressPrompt) =>
      battlefieldCards.find((c) => c.id === p.sourceCardId)?.name === serverPromptCardName;
    setPromptQueue((prev) => (prev.some(duplicate) ? prev.filter((p) => !duplicate(p)) : prev));
  }, [serverPromptCardName, promptQueue, battlefieldCards]);

  const closeActivePrompt = useCallback(() => {
    setPromptQueue((prev) => prev.slice(1));
  }, []);

  const activateEnchantressAbility = useCallback((card: BattlefieldCardViewModel) => {
    setPromptQueue((prev) =>
      prev.some((p) => p.sourceCardId === card.id)
        ? prev
        : [...prev, { kind: 'utopia_sprawl_setup', sourceCardId: card.id }],
    );
  }, []);

  const confirmUtopiaSprawl = useCallback(
    (sourceCardId: string, forestCardId: string | null, color: WubrgColor) => {
      const sprawl = ownCards.find((c) => c.id === sourceCardId);
      const sprawlNum = Number(sourceCardId);
      const colorName = WUBRG_COLOR_NAME[color];
      let forestName: string | null = null;
      if (forestCardId && Number.isFinite(sprawlNum)) {
        const forest = ownCards.find((c) => c.id === forestCardId);
        const forestNum = Number(forestCardId);
        if (forest && Number.isFinite(forestNum)) {
          forestName = forest.name;
          if (sprawl?.attachTargetCardId !== forestNum || sprawl?.attachTargetPlayerId !== playerId) {
            targetCommands?.attach(sprawlNum, { playerId, cardId: forestNum });
          }
        }
      }
      if (Number.isFinite(sprawlNum)) {
        cardCommands.setAnnotation(sprawlNum, colorName);
      }
      onSay?.(
        forestName
          ? `Utopia Sprawl: Enchanted ${forestName} — chosen color: ${colorName}.`
          : `Utopia Sprawl: Chosen color: ${colorName}.`,
      );
      closeActivePrompt();
    },
    [ownCards, playerId, targetCommands, cardCommands, onSay, closeActivePrompt],
  );

  return {
    activePrompt: promptQueue[0] ?? null,
    ownCards,
    activateEnchantressAbility,
    confirmUtopiaSprawl,
    dismissPrompt: closeActivePrompt,
  };
}
