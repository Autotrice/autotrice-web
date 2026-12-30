import { useCallback, useEffect, useRef, useState } from 'react';
import { ZoneName } from '@autotrice/sockatrice';

import { isAdventureSpellFace, metaForFace } from '../../context-menus/CardContextMenu/castFaces';
import { tableRowToGridY } from '../../battlefield/Battlefield/cardPlacement';
import { isResolveLocked } from '../SharedStack/resolveLock';
import type { QueryCardSupportFn } from '../GameBoardCell/useCardSupportCommands';
import { isCardSupportedByServer, recordCardSupport } from '../SeatCard/clientCardRules';
import {
  orderLibraryMovesDescending,
  resolveFetchlandSpec,
  resolveLandRampSpellSpec,
  type LandSearchSpec,
  type LibraryLandMove,
} from '../SeatCard/landSearchRules';
import type {
  BattlefieldCardViewModel,
  PlayerCardViewModel,
  PlayerCounterCommands,
  PlayerCounterViewModel,
  PlayerZoneCommands,
} from './playerBoard.types';
import type { SeatCardMeta } from './useSeatCardMetadata';
import { tapActivatedAbilities } from './useTapActivatedAbility';

const LAND_VISUAL_ROW = tableRowToGridY(0);

export type LandSearchPrompt =
  | { kind: 'confirm_fetch'; cardId: string; cardName: string; spec: LandSearchSpec }
  | { kind: 'confirm_ramp'; stackCardId: string; spec: LandSearchSpec }
  | { kind: 'search_library'; spec: LandSearchSpec; stackCardId?: string };

export interface UseLandSearchArgs {
  isSelf: boolean;
  hydrated: boolean;
  playerId: number;
  gameId?: number | null;
  automateCardEffects?: boolean;
  canQueryCardSupport?: boolean;
  queryCardSupport?: QueryCardSupportFn | null;
  battlefieldCards: readonly BattlefieldCardViewModel[];
  stackCards?: readonly PlayerCardViewModel[];
  revealedLibraryCards?: readonly PlayerCardViewModel[];
  lifeCounter?: PlayerCounterViewModel['life'];
  cardMetaByName: ReadonlyMap<string, SeatCardMeta>;
  counterCommands: PlayerCounterCommands;
  zoneCommands: PlayerZoneCommands;
  onSay?: (message: string) => void;
}

const EMPTY_LIST: readonly PlayerCardViewModel[] = [];

export function useLandSearch({
  isSelf,
  hydrated,
  playerId,
  gameId,
  automateCardEffects,
  canQueryCardSupport,
  queryCardSupport,
  battlefieldCards,
  stackCards = EMPTY_LIST,
  revealedLibraryCards = EMPTY_LIST,
  lifeCounter,
  cardMetaByName,
  counterCommands,
  zoneCommands,
  onSay,
}: UseLandSearchArgs) {
  const [promptQueue, setPromptQueue] = useState<LandSearchPrompt[]>([]);

  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const initializedRef = useRef(false);
  const prevTappedRef = useRef<Map<string, boolean>>(new Map());
  const seenStackIdsRef = useRef<Set<string>>(new Set());

  const ownCards = battlefieldCards.filter(
    (c) => c.ownerPlayerId == null || c.ownerPlayerId === playerId,
  );

  // Detect fetchland taps (false -> true) and ramp sorceries arriving on your stack.
  useEffect(() => {
    if (!isSelf || !hydrated) {
      return;
    }
    const currentOwn = battlefieldCards.filter(
      (c) => c.ownerPlayerId == null || c.ownerPlayerId === playerId,
    );
    const liveIds = new Set(currentOwn.map((c) => c.id));
    const liveStackIds = new Set(stackCards.map((c) => c.id));

    if (!initializedRef.current) {
      initializedRef.current = true;
      for (const c of currentOwn) {
        prevTappedRef.current.set(c.id, c.tapped);
      }
      for (const sc of stackCards) {
        seenStackIdsRef.current.add(sc.id);
      }
      return;
    }

    for (const id of Array.from(prevTappedRef.current.keys())) {
      if (!liveIds.has(id)) {
        prevTappedRef.current.delete(id);
      }
    }
    for (const id of Array.from(seenStackIdsRef.current)) {
      if (!liveStackIds.has(id)) {
        seenStackIdsRef.current.delete(id);
      }
    }

    const additions: LandSearchPrompt[] = [];
    const canCheckServer = Boolean(automateCardEffects && canQueryCardSupport && queryCardSupport && gameId != null);

    for (const c of currentOwn) {
      const wasTapped = prevTappedRef.current.get(c.id);
      prevTappedRef.current.set(c.id, c.tapped);
      if (wasTapped === false && c.tapped && !c.faceDown) {
        const spec = resolveFetchlandSpec(c.name, cardMetaByName.get(c.name));
        if (spec) {
          if (canCheckServer && queryCardSupport && gameId != null) {
            const cardId = c.id;
            const cardName = c.name;
            void (async () => {
              let support = await queryCardSupport(gameId, { cardName });
              if (!mountedRef.current) {
                return;
              }
              if (support && support.abilities.length === 0 && support.faceNames.length > 1) {
                support = await queryCardSupport(gameId, { cardName, faceName: cardName });
              }
              if (!mountedRef.current) {
                return;
              }
              if (support !== null) {
                recordCardSupport(gameId, cardName, isCardSupportedByServer(support));
              }
              if (support === null || (!isCardSupportedByServer(support) && tapActivatedAbilities(support.abilities).length === 0)) {
                setPromptQueue((prev) => (
                  prev.some((p) => p.kind === 'confirm_fetch' && p.cardId === cardId)
                    ? prev
                    : [...prev, { kind: 'confirm_fetch', cardId, cardName, spec }]
                ));
              }
            })();
          } else {
            additions.push({ kind: 'confirm_fetch', cardId: c.id, cardName: c.name, spec });
          }
        }
      }
    }

    for (const sc of stackCards) {
      if (seenStackIdsRef.current.has(sc.id)) {
        continue;
      }
      seenStackIdsRef.current.add(sc.id);
      const spec = resolveLandRampSpellSpec(sc.name, metaForFace(cardMetaByName.get(sc.name), sc.activeFace, sc.name));
      if (spec) {
        if (canCheckServer && queryCardSupport && gameId != null) {
          const stackCardId = sc.id;
          const cardName = sc.name;
          void (async () => {
            const support = await queryCardSupport(gameId, { cardName });
            if (!mountedRef.current || !seenStackIdsRef.current.has(stackCardId)) {
              return;
            }
            if (support !== null) {
              recordCardSupport(gameId, cardName, isCardSupportedByServer(support));
            }
            if (support === null || !isCardSupportedByServer(support)) {
              setPromptQueue((prev) => (
                prev.some((p) => p.kind === 'confirm_ramp' && p.stackCardId === stackCardId)
                  ? prev
                  : [...prev, { kind: 'confirm_ramp', stackCardId, spec }]
              ));
            }
          })();
        } else {
          additions.push({ kind: 'confirm_ramp', stackCardId: sc.id, spec });
        }
      }
    }

    if (additions.length > 0) {
      setPromptQueue((prev) => [...prev, ...additions]);
    }
  }, [
    isSelf,
    hydrated,
    playerId,
    gameId,
    automateCardEffects,
    canQueryCardSupport,
    queryCardSupport,
    battlefieldCards,
    stackCards,
    cardMetaByName,
  ]);

  const closeActivePrompt = useCallback(() => {
    setPromptQueue((prev) => prev.slice(1));
  }, []);

  const startLandSearch = useCallback(
    (spec: LandSearchSpec, stackCardId?: string, replaceActive = false) => {
      zoneCommands.dumpLibrary?.();
      setPromptQueue((prev) => {
        const filtered = stackCardId
          ? prev.filter((p) => !(
            (p.kind === 'confirm_ramp' || p.kind === 'search_library') && p.stackCardId === stackCardId
          ))
          : prev;
        const next: LandSearchPrompt = { kind: 'search_library', spec, stackCardId };
        if (replaceActive && filtered.length > 0 && filtered.length === prev.length) {
          return [next, ...filtered.slice(1)];
        }
        return [next, ...filtered];
      });
    },
    [zoneCommands],
  );

  const crackFetchland = useCallback(
    (card: BattlefieldCardViewModel, replaceActive = false) => {
      const spec = resolveFetchlandSpec(card.name, cardMetaByName.get(card.name));
      if (!spec) {
        return;
      }
      const numericId = Number(card.id);
      if (spec.lifeCost > 0 && lifeCounter) {
        counterCommands.increment(lifeCounter.id, -spec.lifeCost);
      }
      if (Number.isFinite(numericId)) {
        zoneCommands.moveCards(ZoneName.TABLE, [numericId], { zone: ZoneName.GRAVE });
      }
      startLandSearch(spec, undefined, replaceActive);
    },
    [cardMetaByName, lifeCounter, counterCommands, zoneCommands, startLandSearch],
  );

  const startRampFromStack = useCallback(
    (stackCard: PlayerCardViewModel, replaceActive = false) => {
      const spec = resolveLandRampSpellSpec(
        stackCard.name,
        metaForFace(cardMetaByName.get(stackCard.name), stackCard.activeFace, stackCard.name),
      );
      // Searching for a ramp spell is how it resolves.
      if (!spec || isResolveLocked(gameId)) {
        return;
      }
      startLandSearch(spec, stackCard.id, replaceActive);
    },
    [cardMetaByName, gameId, startLandSearch],
  );

  const finishSearchCleanup = useCallback(
    (stackCardId?: string) => {
      zoneCommands.shuffleLibrary();
      zoneCommands.clearLibraryDump?.();
      if (stackCardId) {
        const stackNum = Number(stackCardId);
        const stackCard = stackCards.find((sc) => sc.id === stackCardId);
        if (Number.isFinite(stackNum) && stackCard) {
          const onAdventure = !!stackCard.activeFace && isAdventureSpellFace(
            metaForFace(cardMetaByName.get(stackCard.name), stackCard.activeFace, stackCard.name),
          );
          zoneCommands.moveCards(ZoneName.STACK, [stackNum], { zone: onAdventure ? ZoneName.EXILE : ZoneName.GRAVE });
        }
      }
      closeActivePrompt();
    },
    [zoneCommands, stackCards, cardMetaByName, closeActivePrompt],
  );

  const confirmLandSearch = useCallback(
    (spec: LandSearchSpec, battlefieldIds: readonly string[], handIds: readonly string[], stackCardId?: string) => {
      const moves: LibraryLandMove[] = [];
      const fetchedNames: string[] = [];

      for (const idStr of battlefieldIds) {
        const cardId = Number(idStr);
        if (!Number.isFinite(cardId)) {
          continue;
        }
        const card = revealedLibraryCards.find((c) => c.id === idStr);
        const meta = card ? cardMetaByName.get(card.name) : undefined;
        const tapped = spec.entersTapped || Boolean(meta?.cipt);
        moves.push({ cardId, destination: 'battlefield', tapped });
        if (card) {
          fetchedNames.push(`${card.name}${tapped ? ' (tapped)' : ''}`);
        }
      }
      for (const idStr of handIds) {
        const cardId = Number(idStr);
        if (!Number.isFinite(cardId)) {
          continue;
        }
        const card = revealedLibraryCards.find((c) => c.id === idStr);
        moves.push({ cardId, destination: 'hand' });
        if (card) {
          fetchedNames.push(`${card.name} (to hand)`);
        }
      }

      for (const move of orderLibraryMovesDescending(moves)) {
        if (move.destination === 'battlefield') {
          zoneCommands.moveCards(
            ZoneName.DECK,
            [move.tapped ? { id: move.cardId, tapped: true } : move.cardId],
            { zone: ZoneName.TABLE, index: 'end', row: LAND_VISUAL_ROW },
          );
        } else {
          zoneCommands.moveCards(ZoneName.DECK, [move.cardId], { zone: ZoneName.HAND, index: 'end' });
        }
      }

      if (fetchedNames.length > 0) {
        onSay?.(`${spec.sourceName}: Found ${fetchedNames.join(', ')} and shuffled.`);
      } else {
        onSay?.(`${spec.sourceName}: Failed to find and shuffled.`);
      }
      finishSearchCleanup(stackCardId);
    },
    [revealedLibraryCards, cardMetaByName, zoneCommands, onSay, finishSearchCleanup],
  );

  const failToFind = useCallback(
    (spec: LandSearchSpec, stackCardId?: string) => {
      onSay?.(`${spec.sourceName}: Failed to find and shuffled.`);
      finishSearchCleanup(stackCardId);
    },
    [onSay, finishSearchCleanup],
  );

  const dismissPrompt = useCallback(() => {
    const active = promptQueue[0];
    if (active?.kind === 'search_library') {
      zoneCommands.clearLibraryDump?.();
    }
    closeActivePrompt();
  }, [promptQueue, zoneCommands, closeActivePrompt]);

  return {
    activePrompt: promptQueue[0] ?? null,
    ownCards,
    revealedLibraryCards,
    crackFetchland,
    startRampFromStack,
    confirmLandSearch,
    failToFind,
    dismissPrompt,
  };
}
