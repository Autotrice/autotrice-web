import { useCallback, useEffect, useRef, useState } from 'react';
import { ZoneName } from '@cockatrice/sockatrice';

import { tableRowToGridY } from '../../battlefield/Battlefield/cardPlacement';
import {
  WUBRG_COLOR_NAME,
  type EnchantressAbilityId,
} from '../SeatCard/enchantressRules';
import type { WubrgColor } from '../SeatCard/manaIndicators';
import {
  effectivePower,
  isEnchantmentCard,
  manaValueOf,
} from '../SeatCard/sagaEffects';
import { loreCounterValue, resolveSagaInfo } from '../SeatCard/sagaRules';
import { isClientRuleCard } from '../SeatCard/clientCardRules';
import type {
  BattlefieldCardViewModel,
  PlayerCardCommands,
  PlayerCardViewModel,
  PlayerCounterCommands,
  PlayerCounterViewModel,
  PlayerTargetCommands,
  PlayerZoneCommands,
} from './playerBoard.types';
import type { SeatCardMeta } from './useSeatCardMetadata';

const PERMANENT_ROW = tableRowToGridY(1);
const LAND_ROW = tableRowToGridY(0);

export type EnchantressPrompt =
  | { kind: 'narci_final_chapter'; sagaName: string; sagaManaValue: number }
  | { kind: 'narci_sacrifice'; sacrificedName: string }
  | { kind: 'eivor_damage'; sourceCardId: string; defaultDamage: number }
  | { kind: 'eivor_pick'; excludeIds: readonly string[] }
  | { kind: 'utopia_sprawl_setup'; sourceCardId: string };

export interface UseEnchantressPayoffsArgs {
  isSelf: boolean;
  hydrated: boolean;
  playerId: number;
  battlefieldCards: readonly BattlefieldCardViewModel[];
  graveyardCards?: readonly PlayerCardViewModel[];
  deckCount?: number;
  lifeCounter?: PlayerCounterViewModel['life'];
  cardMetaByName: ReadonlyMap<string, SeatCardMeta>;
  counterCommands: PlayerCounterCommands;
  zoneCommands: PlayerZoneCommands;
  cardCommands: PlayerCardCommands;
  targetCommands?: PlayerTargetCommands;
  onSay?: (message: string) => void;
  /** Source card of the server prompt now open for the local player. A client prompt for the same card is dropped so one ask shows. */
  serverPromptCardName?: string | null;
}

const EMPTY_LIST: readonly PlayerCardViewModel[] = [];

export function useEnchantressPayoffs({
  isSelf,
  hydrated,
  playerId,
  battlefieldCards,
  graveyardCards = EMPTY_LIST,
  deckCount = 0,
  lifeCounter,
  cardMetaByName,
  counterCommands,
  zoneCommands,
  cardCommands,
  targetCommands,
  onSay,
  serverPromptCardName,
}: UseEnchantressPayoffsArgs) {
  const [promptQueue, setPromptQueue] = useState<EnchantressPrompt[]>([]);

  const initializedRef = useRef(false);
  const seenBoardIdsRef = useRef<Set<string>>(new Set());
  const prevBoardInfoRef = useRef<Map<string, { name: string; isEnchantment: boolean }>>(new Map());
  const prevSagaLoreRef = useRef<Map<string, number>>(new Map());

  const ownCards = battlefieldCards.filter(
    (c) => c.ownerPlayerId == null || c.ownerPlayerId === playerId,
  );

  // Watch Utopia Sprawl entering, and Saga final chapters and enchantment sacrifices for Narci.
  useEffect(() => {
    if (!isSelf || !hydrated) {
      return;
    }
    const currentOwn = battlefieldCards.filter(
      (c) => c.ownerPlayerId == null || c.ownerPlayerId === playerId,
    );
    const liveBoardIds = new Set(currentOwn.map((c) => c.id));
    const graveNames = new Set(graveyardCards.map((c) => c.name.toLowerCase()));

    if (!initializedRef.current) {
      initializedRef.current = true;
      for (const c of currentOwn) {
        seenBoardIdsRef.current.add(c.id);
        prevBoardInfoRef.current.set(c.id, {
          name: c.name,
          isEnchantment: isEnchantmentCard(c.name, cardMetaByName.get(c.name)),
        });
        prevSagaLoreRef.current.set(c.id, loreCounterValue(c));
      }
      return;
    }

    const additions: EnchantressPrompt[] = [];

    // 1. Detect enchantments leaving battlefield to graveyard (Narci, Fable Singer sacrifice draw).
    const hasNarci = currentOwn.some((c) => !c.faceDown && isClientRuleCard(c.name, 'narci_sacrifice', 'narci, fable singer'));
    for (const id of Array.from(seenBoardIdsRef.current)) {
      if (!liveBoardIds.has(id)) {
        const prev = prevBoardInfoRef.current.get(id);
        if (hasNarci && prev?.isEnchantment && graveNames.has(prev.name.toLowerCase())) {
          additions.push({ kind: 'narci_sacrifice', sacrificedName: prev.name });
        }
        seenBoardIdsRef.current.delete(id);
        prevBoardInfoRef.current.delete(id);
        prevSagaLoreRef.current.delete(id);
      }
    }

    // 2. Detect newly entered permanents (Utopia Sprawl setup).
    for (const c of currentOwn) {
      if (seenBoardIdsRef.current.has(c.id)) {
        continue;
      }
      const meta = cardMetaByName.get(c.name);
      if (!meta && !c.faceDown) {
        continue;
      }
      seenBoardIdsRef.current.add(c.id);
      const isEnch = !c.faceDown && isEnchantmentCard(c.name, meta);
      prevBoardInfoRef.current.set(c.id, { name: c.name, isEnchantment: isEnch });
      prevSagaLoreRef.current.set(c.id, loreCounterValue(c));

      if (!c.faceDown && isClientRuleCard(c.name, 'utopia_sprawl_setup', 'utopia sprawl')) {
        additions.push({ kind: 'utopia_sprawl_setup', sourceCardId: c.id });
      }
    }

    // 3. Detect Sagas reaching their final chapter (Narci).
    for (const c of currentOwn) {
      const lore = loreCounterValue(c);
      const prevLore = prevSagaLoreRef.current.get(c.id) ?? 0;
      prevSagaLoreRef.current.set(c.id, lore);
      if (lore <= prevLore) {
        continue;
      }
      const meta = cardMetaByName.get(c.name);
      const info = resolveSagaInfo(c, meta);
      if (hasNarci && info && lore >= info.finalChapter && prevLore < info.finalChapter) {
        additions.push({ kind: 'narci_final_chapter', sagaName: c.name, sagaManaValue: manaValueOf(meta) });
      }
    }

    if (additions.length > 0) {
      setPromptQueue((prev) => [...prev, ...additions]);
    }
  }, [
    isSelf,
    hydrated,
    playerId,
    battlefieldCards,
    graveyardCards,
    cardMetaByName,
  ]);

  // The server prompt is the real ask (it blocks the resolve); a client prompt for the same card would be a second one.
  useEffect(() => {
    if (!serverPromptCardName) {
      return;
    }
    const duplicate = (p: EnchantressPrompt) => {
      if (!('sourceCardId' in p)) {
        return false;
      }
      return battlefieldCards.find((c) => c.id === p.sourceCardId)?.name === serverPromptCardName;
    };
    setPromptQueue((prev) => (prev.some(duplicate) ? prev.filter((p) => !duplicate(p)) : prev));
  }, [serverPromptCardName, promptQueue, battlefieldCards]);

  const closeActivePrompt = useCallback(() => {
    setPromptQueue((prev) => prev.slice(1));
  }, []);

  const replaceActivePrompt = useCallback((next: EnchantressPrompt) => {
    setPromptQueue((prev) => (prev.length > 0 ? [next, ...prev.slice(1)] : [next]));
  }, []);

  const millCards = useCallback(
    (count: number) => {
      const actual = Math.min(count, deckCount);
      if (actual <= 0) {
        return 0;
      }
      const indices: number[] = [];
      for (let i = actual - 1; i >= 0; i--) {
        indices.push(i);
      }
      zoneCommands.moveCards(ZoneName.DECK, indices, { zone: ZoneName.GRAVE });
      return actual;
    },
    [deckCount, zoneCommands],
  );

  const activateEnchantressAbility = useCallback(
    (card: BattlefieldCardViewModel, abilityId: EnchantressAbilityId) => {
      if (abilityId === 'eivor_combat_damage') {
        const power = effectivePower(card, cardMetaByName.get(card.name)) || 7;
        setPromptQueue((prev) => [...prev, { kind: 'eivor_damage', sourceCardId: card.id, defaultDamage: power }]);
        return;
      }
      setPromptQueue((prev) => {
        if (prev.some((p) => p.kind === 'utopia_sprawl_setup' && p.sourceCardId === card.id)) {
          return prev;
        }
        return [...prev, { kind: 'utopia_sprawl_setup', sourceCardId: card.id }];
      });
    },
    [cardMetaByName],
  );

  // --- Interactive resolutions ---

  const resolveNarciFinalChapter = useCallback(
    (prompt: Extract<EnchantressPrompt, { kind: 'narci_final_chapter' }>) => {
      if (prompt.sagaManaValue > 0) {
        if (lifeCounter) {
          counterCommands.increment(lifeCounter.id, prompt.sagaManaValue);
        }
        onSay?.(
          `Narci, Fable Singer (${prompt.sagaName}): Each opponent loses ${prompt.sagaManaValue} life `
          + `and I gain ${prompt.sagaManaValue} life!`,
        );
      }
      closeActivePrompt();
    },
    [lifeCounter, counterCommands, onSay, closeActivePrompt],
  );

  const resolveNarciSacrifice = useCallback(() => {
    zoneCommands.draw(1);
    closeActivePrompt();
  }, [zoneCommands, closeActivePrompt]);

  const startEivorMill = useCallback(
    (damage: number) => {
      const preIds = graveyardCards.map((c) => c.id);
      millCards(damage);
      replaceActivePrompt({ kind: 'eivor_pick', excludeIds: preIds });
    },
    [graveyardCards, millCards, replaceActivePrompt],
  );

  const confirmEivorPick = useCallback(
    (sagaId: string | null, landId: string | null) => {
      if (sagaId) {
        const id = Number(sagaId);
        if (Number.isFinite(id)) {
          zoneCommands.moveCards(ZoneName.GRAVE, [id], { zone: ZoneName.TABLE, index: 'end', row: PERMANENT_ROW });
        }
      }
      if (landId && landId !== sagaId) {
        const id = Number(landId);
        if (Number.isFinite(id)) {
          zoneCommands.moveCards(ZoneName.GRAVE, [id], { zone: ZoneName.TABLE, index: 'end', row: LAND_ROW });
        }
      }
      closeActivePrompt();
    },
    [zoneCommands, closeActivePrompt],
  );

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
    graveyardCards,
    activateEnchantressAbility,
    resolveNarciFinalChapter,
    resolveNarciSacrifice,
    startEivorMill,
    confirmEivorPick,
    confirmUtopiaSprawl,
    dismissPrompt: closeActivePrompt,
  };
}
