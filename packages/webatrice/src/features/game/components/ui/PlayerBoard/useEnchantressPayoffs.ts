import { useCallback, useEffect, useRef, useState } from 'react';
import { Phase } from '@cockatrice/datatrice';
import { ZoneName } from '@cockatrice/sockatrice';
import { usePreference } from '@app/hooks';

import { tableRowToGridY } from '../../battlefield/Battlefield/cardPlacement';
import {
  ESPER_TERRA_TRANSFORM,
  WUBRG_COLOR_NAME,
  TOM_PROTECTED_TAG,
  enchantressAbilitiesForCard,
  findFirstLibrarySaga,
  isTomBombadilProtected,
  reanimationSpellKindForCard,
  type EnchantressAbilityId,
} from '../SeatCard/enchantressRules';
import type { WubrgColor } from '../SeatCard/manaIndicators';
import { addTagToAnnotation, removeTagFromAnnotation } from '../SeatCard/interactionSpells';
import {
  effectivePower,
  isEnchantmentCard,
  isLandCard,
  manaValueOf,
} from '../SeatCard/sagaEffects';
import { loreCounterValue, resolveSagaInfo } from '../SeatCard/sagaRules';
import { areClientRulesActive, clientRuleFor, isClientRuleCard, isClientRuleConfirmed } from '../SeatCard/clientCardRules';
import type {
  BattlefieldCardViewModel,
  PlayerCardCommands,
  PlayerCardViewModel,
  PlayerCounterCommands,
  PlayerCounterViewModel,
  PlayerTargetCommands,
  PlayerZoneCommands,
  SeatMoveCard,
} from './playerBoard.types';
import type { SeatCardMeta } from './useSeatCardMetadata';

const PERMANENT_ROW = tableRowToGridY(1);
const LAND_ROW = tableRowToGridY(0);

export type EnchantressPrompt =
  | {
    kind: 'saga_final_payoffs';
    sagaName: string;
    sagaManaValue: number;
    hasTomBombadil: boolean;
    hasNarci: boolean;
    hasHistoriansBoon: boolean;
  }
  | {
    kind: 'tom_bombadil_cascade';
    sagaName?: string;
    libraryDumped: boolean;
  }
  | { kind: 'narci_sacrifice'; sacrificedName: string }
  | { kind: 'smothering_tithe' }
  | { kind: 'eivor_damage'; sourceCardId: string; defaultDamage: number }
  | { kind: 'eivor_pick'; excludeIds: readonly string[] }
  | { kind: 'terra_etb'; sourceCardId: string }
  | { kind: 'terra_pick'; excludeIds: readonly string[] }
  | { kind: 'utopia_sprawl_setup'; sourceCardId: string }
  | { kind: 'terra_trance'; sourceCardId: string }
  | { kind: 'replenish'; stackCardId: string; spellName: string }
  | { kind: 'resurgent_suspend_cast'; exileCardId: string }
  | { kind: 'dance_of_the_manse'; stackCardId: string };

export interface UseEnchantressPayoffsArgs {
  isSelf: boolean;
  hydrated: boolean;
  isActive: boolean;
  activePhase: number | undefined;
  playerId: number;
  battlefieldCards: readonly BattlefieldCardViewModel[];
  stackCards?: readonly PlayerCardViewModel[];
  graveyardCards?: readonly PlayerCardViewModel[];
  exileCards?: readonly PlayerCardViewModel[];
  revealedLibraryCards?: readonly PlayerCardViewModel[];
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

const isTomBombadil = (cardName: string): boolean => cardName.toLowerCase() === 'tom bombadil';

export function useEnchantressPayoffs({
  isSelf,
  hydrated,
  isActive,
  activePhase,
  playerId,
  battlefieldCards,
  stackCards = EMPTY_LIST,
  graveyardCards = EMPTY_LIST,
  exileCards = EMPTY_LIST,
  revealedLibraryCards = EMPTY_LIST,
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
  const annotateTokens = usePreference('annotateTokens');
  const [promptQueue, setPromptQueue] = useState<EnchantressPrompt[]>([]);
  const [suspendedResurgent, setSuspendedResurgent] = useState<{ cardId: string; timeCounters: number } | null>(null);

  const initializedRef = useRef(false);
  const seenBoardIdsRef = useRef<Set<string>>(new Set());
  const prevBoardInfoRef = useRef<Map<string, { name: string; isEnchantment: boolean }>>(new Map());
  const prevSagaLoreRef = useRef<Map<string, number>>(new Map());
  const seenStackIdsRef = useRef<Set<string>>(new Set());
  const seenExileIdsRef = useRef<Set<string>>(new Set());
  const tomUsedThisTurnRef = useRef(false);
  const lastSentTomAnnotationRef = useRef<Map<string, string>>(new Map());
  const prevPhaseRef = useRef<number | undefined>(undefined);
  const prevActiveRef = useRef(false);

  const ownCards = battlefieldCards.filter(
    (c) => c.ownerPlayerId == null || c.ownerPlayerId === playerId,
  );
  const tomProtected = isTomBombadilProtected(ownCards, cardMetaByName);
  const mayTagTom = isSelf && hydrated
    && ownCards.some((c) => !c.faceDown && isTomBombadil(c.name) && isClientRuleConfirmed(c.name));

  // Sync Tom Bombadil's "Hexproof, indestructible" battlefield annotation whenever
  // total lore counters among your Sagas crosses the 4-counter threshold. The tag is added only once
  // the server is known not to automate Tom, but it is taken away either way: a tag from before the
  // server automated him (or before a reload) has nothing else to remove it.
  useEffect(() => {
    if (!isSelf || !hydrated || !areClientRulesActive()) {
      return;
    }
    const currentOwn = battlefieldCards.filter(
      (c) => c.ownerPlayerId == null || c.ownerPlayerId === playerId,
    );
    const liveTomIds = new Set<string>();
    const protectedNow = isTomBombadilProtected(currentOwn, cardMetaByName);

    for (const c of currentOwn) {
      if (c.faceDown || !isTomBombadil(c.name)) {
        continue;
      }
      liveTomIds.add(c.id);
      const numericId = Number(c.id);
      if (!Number.isFinite(numericId)) {
        continue;
      }
      const currentAnnotation = (c.annotation ?? '').trim();
      let desired: string | null = null;
      if (protectedNow) {
        const next = addTagToAnnotation(c.annotation, TOM_PROTECTED_TAG);
        if (mayTagTom && next !== currentAnnotation) {
          desired = next;
        }
      } else {
        const stripped = removeTagFromAnnotation(c.annotation, TOM_PROTECTED_TAG);
        if (stripped !== null && stripped !== currentAnnotation) {
          desired = stripped;
        }
      }

      if (desired === null) {
        lastSentTomAnnotationRef.current.delete(c.id);
      } else if (lastSentTomAnnotationRef.current.get(c.id) !== desired) {
        lastSentTomAnnotationRef.current.set(c.id, desired);
        cardCommands.setAnnotation(numericId, desired);
      }
    }

    for (const id of Array.from(lastSentTomAnnotationRef.current.keys())) {
      if (!liveTomIds.has(id)) {
        lastSentTomAnnotationRef.current.delete(id);
      }
    }
  }, [isSelf, hydrated, playerId, battlefieldCards, cardMetaByName, cardCommands, mayTagTom]);

  // Watch Enchantment ETBs, Saga final chapters, Narci sacrifices, Terra ETB,
  // reanimation spells on stack, and Resurgent Belief Suspend 2 upkeep ticks.
  useEffect(() => {
    if (!isSelf || !hydrated) {
      return;
    }
    const currentOwn = battlefieldCards.filter(
      (c) => c.ownerPlayerId == null || c.ownerPlayerId === playerId,
    );
    const liveBoardIds = new Set(currentOwn.map((c) => c.id));
    const liveStackIds = new Set(stackCards.map((c) => c.id));
    const liveExileIds = new Set(exileCards.map((c) => c.id));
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
      for (const sc of stackCards) {
        seenStackIdsRef.current.add(sc.id);
      }
      for (const ec of exileCards) {
        seenExileIdsRef.current.add(ec.id);
      }
      prevPhaseRef.current = activePhase;
      prevActiveRef.current = isActive;
      return;
    }

    // Reset Tom Bombadil's once-per-turn guard when turn switches or enters Untap.
    const newTurn = (isActive && !prevActiveRef.current)
      || (!isActive && prevActiveRef.current)
      || (activePhase === Phase.Untap && prevPhaseRef.current !== Phase.Untap);
    if (newTurn) {
      tomUsedThisTurnRef.current = false;
    }

    const enteredUpkeep = isActive
      && activePhase === Phase.Upkeep
      && (prevPhaseRef.current !== Phase.Upkeep || !prevActiveRef.current);

    prevPhaseRef.current = activePhase;
    prevActiveRef.current = isActive;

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

    // 2. Detect newly entered enchantments (Constellation/Eerie/Historian's Boon) & Terra ETB.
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

      if (!c.faceDown && isClientRuleCard(c.name, 'terra_trance', 'terra, magical adept')) {
        additions.push({ kind: 'terra_etb', sourceCardId: c.id });
      }
      if (!c.faceDown && isClientRuleCard(c.name, 'utopia_sprawl_setup', 'utopia sprawl')) {
        additions.push({ kind: 'utopia_sprawl_setup', sourceCardId: c.id });
      }
    }

    // 3. Detect Sagas reaching their final chapter (Tom Bombadil, Narci, Historian's Boon).
    const hasTom = !tomUsedThisTurnRef.current
      && currentOwn.some((c) => !c.faceDown && isClientRuleCard(c.name, 'tom_bombadil_cascade', 'tom bombadil'));
    const hasBoon = currentOwn.some((c) => !c.faceDown && isClientRuleCard(c.name, 'historians_boon', 'historian\'s boon'));
    for (const c of currentOwn) {
      const lore = loreCounterValue(c);
      const prevLore = prevSagaLoreRef.current.get(c.id) ?? 0;
      prevSagaLoreRef.current.set(c.id, lore);
      if (lore <= prevLore) {
        continue;
      }
      const meta = cardMetaByName.get(c.name);
      const info = resolveSagaInfo(c, meta);
      if (info && lore >= info.finalChapter && prevLore < info.finalChapter && (hasTom || hasNarci || hasBoon)) {
        additions.push({
          kind: 'saga_final_payoffs',
          sagaName: c.name,
          sagaManaValue: manaValueOf(meta),
          hasTomBombadil: hasTom,
          hasNarci,
          hasHistoriansBoon: hasBoon,
        });
      }
    }

    // 4. Detect Replenish / Resurgent Belief / Dance of the Manse on stack.
    for (const id of Array.from(seenStackIdsRef.current)) {
      if (!liveStackIds.has(id)) {
        seenStackIdsRef.current.delete(id);
      }
    }
    for (const sc of stackCards) {
      if (seenStackIdsRef.current.has(sc.id)) {
        continue;
      }
      seenStackIdsRef.current.add(sc.id);
      const kind = reanimationSpellKindForCard(sc.name);
      if (kind === 'replenish' || kind === 'resurgent_belief') {
        additions.push({ kind: 'replenish', stackCardId: sc.id, spellName: sc.name });
      } else if (kind === 'dance_of_the_manse') {
        additions.push({ kind: 'dance_of_the_manse', stackCardId: sc.id });
      }
    }

    // 5. Track Resurgent Belief Suspend 2 in Exile & tick down on Upkeep.
    for (const id of Array.from(seenExileIdsRef.current)) {
      if (!liveExileIds.has(id)) {
        seenExileIdsRef.current.delete(id);
      }
    }
    let nextSuspended = suspendedResurgent;
    if (nextSuspended && !liveExileIds.has(nextSuspended.cardId)) {
      nextSuspended = null;
    }
    for (const ec of exileCards) {
      if (seenExileIdsRef.current.has(ec.id)) {
        continue;
      }
      seenExileIdsRef.current.add(ec.id);
      if (isClientRuleCard(ec.name, 'resurgent_belief', 'resurgent belief')) {
        nextSuspended = { cardId: ec.id, timeCounters: 2 };
      }
    }
    if (enteredUpkeep && nextSuspended && nextSuspended.timeCounters > 0) {
      const remaining = nextSuspended.timeCounters - 1;
      if (remaining === 0) {
        additions.push({ kind: 'resurgent_suspend_cast', exileCardId: nextSuspended.cardId });
        nextSuspended = null;
      } else {
        nextSuspended = { ...nextSuspended, timeCounters: remaining };
      }
    }
    if (
      nextSuspended?.cardId !== suspendedResurgent?.cardId
      || nextSuspended?.timeCounters !== suspendedResurgent?.timeCounters
    ) {
      setSuspendedResurgent(nextSuspended);
    }

    if (additions.length > 0) {
      setPromptQueue((prev) => [...prev, ...additions]);
    }
  }, [
    isSelf,
    hydrated,
    isActive,
    activePhase,
    playerId,
    battlefieldCards,
    stackCards,
    graveyardCards,
    exileCards,
    cardMetaByName,
    suspendedResurgent,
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

  const executeTerraTrance = useCallback(
    (sourceCardId: string, closePrompt: boolean) => {
      const numericId = Number(sourceCardId);
      const transform = clientRuleFor('Terra, Magical Adept', 'terra_trance', ESPER_TERRA_TRANSFORM);
      if (transform && Number.isFinite(numericId)) {
        void cardCommands.createToken({
          name: transform.name,
          color: transform.color,
          pt: transform.pt,
          annotation: annotateTokens ? transform.annotation : '',
          destroyOnZoneChange: false,
          faceDown: false,
          targetCardId: numericId,
          targetMode: 'transform_into',
        });
        onSay?.('Terra, Magical Adept: Trance — transformed into Esper Terra!');
      }
      if (closePrompt) {
        closeActivePrompt();
      }
    },
    [cardCommands, annotateTokens, onSay, closeActivePrompt],
  );

  const confirmTerraTrance = useCallback(
    (sourceCardId: string) => executeTerraTrance(sourceCardId, true),
    [executeTerraTrance],
  );

  const onTapCards = useCallback(
    (tappedCards: readonly BattlefieldCardViewModel[]) => {
      if (!isSelf || tappedCards.length === 0) {
        return;
      }
      for (const card of tappedCards) {
        if (card.faceDown) {
          continue;
        }
        const tapAbilities = enchantressAbilitiesForCard(card.name).filter((a) => a.requiresUntapped);
        if (tapAbilities.some((a) => a.id === 'terra_trance')) {
          setPromptQueue((prev) => {
            if (prev.some((p) => p.kind === 'terra_trance' && p.sourceCardId === card.id)) {
              return prev;
            }
            return [...prev, { kind: 'terra_trance', sourceCardId: card.id }];
          });
        }
      }
    },
    [isSelf],
  );

  const activateEnchantressAbility = useCallback(
    (card: BattlefieldCardViewModel, abilityId: EnchantressAbilityId) => {
      if (abilityId === 'tom_bombadil_cascade') {
        zoneCommands.dumpLibrary?.();
        setPromptQueue((prev) => [...prev, { kind: 'tom_bombadil_cascade', libraryDumped: true }]);
        return;
      }
      if (abilityId === 'smothering_tithe_treasure') {
        setPromptQueue((prev) => [...prev, { kind: 'smothering_tithe' }]);
        return;
      }
      if (abilityId === 'eivor_combat_damage') {
        const power = effectivePower(card, cardMetaByName.get(card.name)) || 7;
        setPromptQueue((prev) => [...prev, { kind: 'eivor_damage', sourceCardId: card.id, defaultDamage: power }]);
        return;
      }
      if (abilityId === 'utopia_sprawl_setup') {
        setPromptQueue((prev) => {
          if (prev.some((p) => p.kind === 'utopia_sprawl_setup' && p.sourceCardId === card.id)) {
            return prev;
          }
          return [...prev, { kind: 'utopia_sprawl_setup', sourceCardId: card.id }];
        });
        return;
      }
      if (abilityId === 'terra_trance') {
        executeTerraTrance(card.id, false);
      }
    },
    [cardMetaByName, zoneCommands, executeTerraTrance],
  );

  const activateReanimationSpell = useCallback((stackCard: PlayerCardViewModel) => {
    const kind = reanimationSpellKindForCard(stackCard.name);
    if (kind === 'replenish' || kind === 'resurgent_belief') {
      setPromptQueue((prev) => {
        if (prev.some((p) => p.kind === 'replenish' && p.stackCardId === stackCard.id)) {
          return prev;
        }
        return [...prev, { kind: 'replenish', stackCardId: stackCard.id, spellName: stackCard.name }];
      });
    } else if (kind === 'dance_of_the_manse') {
      setPromptQueue((prev) => {
        if (prev.some((p) => p.kind === 'dance_of_the_manse' && p.stackCardId === stackCard.id)) {
          return prev;
        }
        return [...prev, { kind: 'dance_of_the_manse', stackCardId: stackCard.id }];
      });
    }
  }, []);

  // --- Interactive resolutions ---

  const resolveSagaFinalPayoffs = useCallback(
    (prompt: Extract<EnchantressPrompt, { kind: 'saga_final_payoffs' }>) => {
      if (prompt.hasNarci && prompt.sagaManaValue > 0) {
        if (lifeCounter) {
          counterCommands.increment(lifeCounter.id, prompt.sagaManaValue);
        }
        onSay?.(
          `Narci, Fable Singer (${prompt.sagaName}): Each opponent loses ${prompt.sagaManaValue} life `
          + `and I gain ${prompt.sagaManaValue} life!`,
        );
      }
      if (prompt.hasHistoriansBoon) {
        void cardCommands.createToken({
          name: 'Angel',
          color: 'w',
          pt: '4/4',
          annotation: annotateTokens ? 'Flying, vigilance' : '',
          destroyOnZoneChange: true,
          faceDown: false,
        });
      }
      if (prompt.hasTomBombadil) {
        tomUsedThisTurnRef.current = true;
        zoneCommands.dumpLibrary?.();
        replaceActivePrompt({ kind: 'tom_bombadil_cascade', sagaName: prompt.sagaName, libraryDumped: true });
        return;
      }
      closeActivePrompt();
    },
    [lifeCounter, counterCommands, cardCommands, annotateTokens, zoneCommands, onSay, replaceActivePrompt, closeActivePrompt],
  );

  const executeTomCascade = useCallback(() => {
    const hit = findFirstLibrarySaga(revealedLibraryCards, cardMetaByName);
    if (!hit) {
      zoneCommands.shuffleLibrary();
      zoneCommands.clearLibraryDump?.();
      onSay?.('Tom Bombadil: Revealed library — no Saga cards found, shuffled.');
      closeActivePrompt();
      return;
    }
    const revealCount = hit.index + 1;
    zoneCommands.reveal(ZoneName.DECK, 'all', { top: revealCount });
    // Put the found Saga (at positional index hit.index) onto the battlefield first.
    zoneCommands.moveCards(ZoneName.DECK, [hit.index], {
      zone: ZoneName.TABLE,
      index: 'end',
      row: PERMANENT_ROW,
    });
    // Put the remaining revealed non-Saga cards (indices hit.index - 1 .. 0) on bottom in random order.
    if (hit.index > 0) {
      const rest: number[] = [];
      for (let i = hit.index - 1; i >= 0; i--) {
        rest.push(i);
      }
      zoneCommands.moveCards(ZoneName.DECK, rest, {
        zone: ZoneName.DECK,
        reversed: true,
        shuffleMoved: true,
      });
    }
    zoneCommands.clearLibraryDump?.();
    onSay?.(`Tom Bombadil: Revealed ${revealCount} card(s) and put ${hit.card.name} onto the battlefield!`);
    closeActivePrompt();
  }, [revealedLibraryCards, cardMetaByName, zoneCommands, onSay, closeActivePrompt]);

  const resolveNarciSacrifice = useCallback(() => {
    zoneCommands.draw(1);
    closeActivePrompt();
  }, [zoneCommands, closeActivePrompt]);

  const createSmotheringTreasures = useCallback(
    (count: number) => {
      for (let i = 0; i < count; i++) {
        void cardCommands.createToken({
          name: 'Treasure',
          color: '',
          pt: '',
          annotation: annotateTokens ? 'Artifact — {T}, Sacrifice: Add one mana of any color.' : '',
          destroyOnZoneChange: true,
          faceDown: false,
        });
      }
      closeActivePrompt();
    },
    [cardCommands, annotateTokens, closeActivePrompt],
  );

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

  const startTerraMill = useCallback(() => {
    const preIds = graveyardCards.map((c) => c.id);
    millCards(5);
    replaceActivePrompt({ kind: 'terra_pick', excludeIds: preIds });
  }, [graveyardCards, millCards, replaceActivePrompt]);

  const confirmTerraPick = useCallback(
    (enchantmentId: string | null) => {
      if (enchantmentId) {
        const id = Number(enchantmentId);
        if (Number.isFinite(id)) {
          zoneCommands.moveCards(ZoneName.GRAVE, [id], { zone: ZoneName.HAND, index: 'end' });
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

  const confirmReplenish = useCallback(
    (stackCardId: string, selectedGraveIds: readonly string[], spellName: string) => {
      const ids = selectedGraveIds.map((id) => Number(id)).filter((id) => Number.isFinite(id));
      if (ids.length > 0) {
        zoneCommands.moveCards(ZoneName.GRAVE, ids, { zone: ZoneName.TABLE, index: 'end', row: PERMANENT_ROW });
      }
      const stackNum = Number(stackCardId);
      if (Number.isFinite(stackNum) && stackCards.some((sc) => sc.id === stackCardId)) {
        zoneCommands.moveCards(ZoneName.STACK, [stackNum], { zone: ZoneName.GRAVE });
      }
      onSay?.(`${spellName}: Returned ${ids.length} enchantment(s) from graveyard to battlefield!`);
      closeActivePrompt();
    },
    [stackCards, zoneCommands, onSay, closeActivePrompt],
  );

  const castSuspendedResurgent = useCallback(
    (exileCardId: string) => {
      const numericId = Number(exileCardId);
      if (Number.isFinite(numericId)) {
        zoneCommands.moveCards(ZoneName.EXILE, [numericId], { zone: ZoneName.STACK, index: 'end' });
      }
      closeActivePrompt();
    },
    [zoneCommands, closeActivePrompt],
  );

  const confirmDanceOfTheManse = useCallback(
    (stackCardId: string, x: number, selectedGraveIds: readonly string[]) => {
      const animate = x >= 6;
      const cards: SeatMoveCard[] = [];
      for (const idStr of selectedGraveIds) {
        const id = Number(idStr);
        if (!Number.isFinite(id)) {
          continue;
        }
        const graveCard = graveyardCards.find((c) => c.id === idStr);
        const meta = graveCard ? cardMetaByName.get(graveCard.name) : undefined;
        const alreadyLand = graveCard ? isLandCard(graveCard.name, meta) : false;
        cards.push(animate && !alreadyLand ? { id, pt: '4/4' } : id);
      }
      if (cards.length > 0) {
        zoneCommands.moveCards(ZoneName.GRAVE, cards, {
          zone: ZoneName.TABLE,
          index: 'end',
          row: animate ? tableRowToGridY(2) : PERMANENT_ROW,
        });
      }
      const stackNum = Number(stackCardId);
      if (Number.isFinite(stackNum) && stackCards.some((sc) => sc.id === stackCardId)) {
        zoneCommands.moveCards(ZoneName.STACK, [stackNum], { zone: ZoneName.GRAVE });
      }
      onSay?.(
        `Dance of the Manse (X=${x}): Returned ${cards.length} card(s)`
        + `${animate ? ' as 4/4 creatures' : ''}!`,
      );
      closeActivePrompt();
    },
    [graveyardCards, stackCards, cardMetaByName, zoneCommands, onSay, closeActivePrompt],
  );

  const dismissPrompt = useCallback(() => {
    const active = promptQueue[0];
    if (active?.kind === 'tom_bombadil_cascade' && active.libraryDumped) {
      zoneCommands.clearLibraryDump?.();
    }
    closeActivePrompt();
  }, [promptQueue, zoneCommands, closeActivePrompt]);

  return {
    activePrompt: promptQueue[0] ?? null,
    suspendedResurgent,
    tomProtected,
    ownCards,
    graveyardCards,
    revealedLibraryCards,
    onTapCards,
    activateEnchantressAbility,
    activateReanimationSpell,
    confirmTerraTrance,
    resolveSagaFinalPayoffs,
    executeTomCascade,
    resolveNarciSacrifice,
    createSmotheringTreasures,
    startEivorMill,
    confirmEivorPick,
    startTerraMill,
    confirmTerraPick,
    confirmUtopiaSprawl,
    confirmReplenish,
    castSuspendedResurgent,
    confirmDanceOfTheManse,
    dismissPrompt,
  };
}
