import { useCallback, useEffect, useRef, useState } from 'react';
import { useStore } from 'react-redux';
import { games } from '@autotrice/data';
import { ZoneName, isBuiltinZone } from '@autotrice/sockatrice';
import type { MoveCardParams } from '@autotrice/sockatrice/generated';
import { useMountedRef } from '@app/hooks';
import type { RootState } from '@app/store';
import type { useManaCommands } from './GameBoardCell/useManaCommands';
import type { useIncrementCounterFor } from './GameBoardCell/usePlayerCounterCommands';
import { readCounterSnapshot } from './manaCastGate.helpers';
import type { CastRefusal, FacePlay, GateCommitFn } from './manaCastGate.types';

/**
 * The reason of the newest CAST_RESTRICTED notice about this cast that came in after @p since (the last log line
 * before the cast), or null when none did. The server posts it under the caster's id (the player whose stack the spell
 * is on, whoever owns the zone it came from) when the move to the stack breaks a CantBeCast static, and when it refuses
 * the automated payment for a cast restriction or for timing; always before the command's answer, so the answer's
 * callback can read it. A notice that names a card id must name this spell (on the stack, or where it came from);
 * one without falls back to the card name. Every notice about this cast goes into @p claimed, so the fallback for
 * casts the gate never saw leaves them alone.
 */
export function findCastRestriction(
  state: RootState,
  gameId: number,
  cast: { casterId: number; cardName: string; cardIds: readonly number[] },
  since: unknown,
  claimed?: WeakSet<object>,
): string | null {
  const messages = games.Selectors.getMessages(state, gameId);
  let newest: string | null = null;
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i];
    if (message === since) {
      break;
    }
    const descriptor = message.descriptor;
    if (message.playerId !== cast.casterId || descriptor?.kind !== 'castRestricted') {
      continue;
    }
    const { cardId, cardName, reason } = descriptor.params;
    const matches = cardId != null && cardId >= 0 ? cast.cardIds.includes(cardId) : cardName === cast.cardName;
    if (matches) {
      claimed?.add(message);
      newest ??= reason;
      if (!claimed) {
        break;
      }
    }
  }
  return newest;
}

/**
 * How long a CAST_RESTRICTED notice about the local player's own cast waits for the gate to claim it before the
 * fallback shows it. The server posts the notice just before the command's answer, so the gate claims a cast it
 * watches well within this.
 */
export const CAST_REFUSAL_FALLBACK_MS = 500;

/** The last log line now: a later CAST_RESTRICTED notice is about what is sent next. */
export function lastMessage(state: RootState, gameId: number): unknown {
  const messages = games.Selectors.getMessages(state, gameId);
  return messages[messages.length - 1];
}

export function findMovedStackCardId(
  stackZone: {
    order: readonly number[];
    byId: Record<number, { name?: string; destroyOnZoneChange?: boolean; abilityToken?: boolean }>;
  } | undefined,
  existingIds: ReadonlySet<number>,
  sourceCardId: number,
  cardName: string,
): number | null {
  if (!stackZone) {
    return null;
  }
  const isCastSpell = (
    card: { name?: string; destroyOnZoneChange?: boolean; abilityToken?: boolean } | undefined,
  ) => card?.name === cardName && !card.abilityToken && !card.destroyOnZoneChange;
  // Prefer the newest non-token spell on stack not present before the move (Servatrice assigns a fresh id on
  // HAND -> STACK, and a self SpellCast trigger such as Genesis Hydra places a same-named ability/trigger token
  // above the spell on the stack in the same Command_MoveCard).
  for (let i = stackZone.order.length - 1; i >= 0; i--) {
    const id = stackZone.order[i];
    if (!existingIds.has(id) && isCastSpell(stackZone.byId[id])) {
      return id;
    }
  }
  if (isCastSpell(stackZone.byId[sourceCardId])) {
    return sourceCardId;
  }
  return null;
}

export interface UseCastRefusalWatcherArgs {
  gameId: number | undefined;
  readOnly: boolean;
  manaCommands: ReturnType<typeof useManaCommands>;
  incrementCounter: ReturnType<typeof useIncrementCounterFor>;
  onOfferRefusal: (stackCardId: number) => void;
}

/**
 * Watches server `CAST_RESTRICTED` notices (both watched casts and unwatched fallback casts),
 * queues `CastRefusal` offers, and returns refused spells back to their source zone.
 */
export function useCastRefusalWatcher({
  gameId,
  readOnly,
  manaCommands,
  incrementCounter,
  onOfferRefusal,
}: UseCastRefusalWatcherArgs) {
  const store = useStore<RootState>();
  const mountedRef = useMountedRef();
  // Refusals queue up: a second one waits until the first is answered.
  const [castRefusals, setCastRefusals] = useState<readonly CastRefusal[]>([]);
  const castRefusal = castRefusals[0] ?? null;
  // CAST_RESTRICTED notices a watched cast already answered, and the stack cards a refusal was offered for.
  const claimedNoticesRef = useRef(new WeakSet<object>());
  const offeredStackIdsRef = useRef(new Set<number>());

  useEffect(() => {
    setCastRefusals([]);
    offeredStackIdsRef.current = new Set();
  }, [gameId, readOnly]);

  const commanderTaxOf = useCallback(
    (playerId: number, cardName: string): number | undefined => {
      if (gameId == null) {
        return undefined;
      }
      const countersMap = games.Selectors.getPlayer(store.getState(), gameId, playerId)?.counters;
      return readCounterSnapshot(countersMap).commanderTaxByCardLower.get(cardName.trim().toLowerCase());
    },
    [gameId, store],
  );

  /** A cast the server refused with a CAST_RESTRICTED notice (autotrice#2106): pay nothing, say why, let the caster pick. */
  const offerCastRefusal = useCallback(
    (refusal: CastRefusal) => {
      offeredStackIdsRef.current.add(refusal.stackCardId);
      onOfferRefusal(refusal.stackCardId);
      setCastRefusals((prev) => [...prev.filter((r) => r.stackCardId !== refusal.stackCardId), refusal]);
    },
    [onOfferRefusal],
  );

  /**
   * Send the refused spell back where it was cast from, as a cancelled cast. A commander's tax goes back down once the
   * move succeeded; a spell that already left the stack (countered, resolved) is left alone.
   */
  const returnRefusedCast = useCallback(() => {
    const refusal = castRefusal;
    setCastRefusals((prev) => prev.slice(1));
    if (gameId == null || !manaCommands || refusal == null) {
      return;
    }
    const { playerId, stackCardId, startZone, cardName, commanderTaxBefore } = refusal;
    const stackNow = games.Selectors.getZone(store.getState(), gameId, playerId, ZoneName.STACK);
    if (!stackNow?.byId[stackCardId]) {
      return;
    }
    const targetZone = startZone ?? ZoneName.HAND;
    const lowerTax = () => {
      if (!mountedRef.current || isBuiltinZone(targetZone) || commanderTaxBefore == null || !incrementCounter) {
        return;
      }
      // Casting from the command zone raised the tax (server: COMMANDER_TAX_PER_CAST); the cast did not happen.
      const countersMap = games.Selectors.getPlayer(store.getState(), gameId, playerId)?.counters;
      const snapshot = readCounterSnapshot(countersMap);
      const lower = cardName.trim().toLowerCase();
      const taxId = snapshot.commanderTaxIdByCardLower.get(lower);
      const raised = (snapshot.commanderTaxByCardLower.get(lower) ?? 0) - commanderTaxBefore;
      if (taxId != null && raised > 0) {
        incrementCounter(playerId, taxId, -raised);
      }
    };
    manaCommands.returnRefusedCast({
      startPlayerId: playerId,
      startZone: ZoneName.STACK,
      cardsToMove: { card: [{ cardId: stackCardId }] },
      targetPlayerId: playerId,
      targetZone,
      // A cast from the top of the library goes back on top.
      x: targetZone === ZoneName.DECK ? 0 : -1,
      y: 0,
      isReversed: false,
    } as MoveCardParams, lowerTax);
  }, [castRefusal, gameId, manaCommands, store, incrementCounter, mountedRef]);

  const keepRefusedCast = useCallback(() => {
    setCastRefusals((prev) => prev.slice(1));
  }, []);

  // Fallback (autotrice#2106): a CAST_RESTRICTED notice about the local player's own cast that no watched cast claimed
  // (the cast went around the gate) still opens the refusal panel instead of leaving only a log line. Notices already
  // in the log when this starts are history and stay there.
  useEffect(() => {
    if (gameId == null || readOnly) {
      return undefined;
    }
    const seen = new WeakSet<object>();
    let lastMessages = games.Selectors.getMessages(store.getState(), gameId);
    for (const message of lastMessages) {
      seen.add(message);
    }
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const offerUnclaimed = (message: (typeof lastMessages)[number]) => {
      const descriptor = message.descriptor;
      if (!mountedRef.current || claimedNoticesRef.current.has(message) || descriptor?.kind !== 'castRestricted') {
        return;
      }
      const state = store.getState();
      const playerId = games.Selectors.getLocalPlayerId(state, gameId);
      if (playerId == null || message.playerId !== playerId) {
        return;
      }
      const { cardId, cardName, reason } = descriptor.params;
      const hasCardId = cardId != null && cardId >= 0;
      if (hasCardId) {
        // Only a spell still on the caster's stack; a face-down cast is never refused over a notice.
        const card = games.Selectors.getZone(state, gameId, playerId, ZoneName.STACK)?.byId[cardId];
        if (!card || card.faceDown || offeredStackIdsRef.current.has(cardId)) {
          return;
        }
      }
      offerCastRefusal({ playerId, stackCardId: hasCardId ? cardId : -1, cardName, reason, unwatched: true });
    };
    const unsubscribe = store.subscribe(() => {
      const messages = games.Selectors.getMessages(store.getState(), gameId);
      if (messages === lastMessages) {
        return;
      }
      lastMessages = messages;
      for (let i = messages.length - 1; i >= 0 && !seen.has(messages[i]); i--) {
        const message = messages[i];
        seen.add(message);
        if (message.descriptor?.kind !== 'castRestricted') {
          continue;
        }
        const timer = setTimeout(() => {
          timers.delete(timer);
          offerUnclaimed(message);
        }, CAST_REFUSAL_FALLBACK_MS);
        timers.add(timer);
      }
    });
    return () => {
      unsubscribe();
      timers.forEach(clearTimeout);
    };
  }, [gameId, readOnly, store, offerCastRefusal, mountedRef]);

  /**
   * Commit a cast that pays nothing (a zero-cost spell, or "cast without paying"): a CAST_RESTRICTED notice the move
   * posts still sends the spell back (autotrice#2106).
   */
  const commitWatchingRestriction = useCallback(
    (args: {
      playerId: number;
      cardId: number;
      cardName: string;
      startZone?: string;
      targetZone?: string;
      commit: GateCommitFn;
      play?: FacePlay;
    }) => {
      const { playerId, cardId, cardName, startZone, targetZone, commit, play } = args;
      if (gameId == null || targetZone !== ZoneName.STACK) {
        commit(undefined, play, true);
        return;
      }
      const stackBefore = games.Selectors.getZone(store.getState(), gameId, playerId, ZoneName.STACK);
      const existingStackIds = new Set<number>(stackBefore?.order ?? []);
      const lastMessageBefore = lastMessage(store.getState(), gameId);
      const commanderTaxBefore = commanderTaxOf(playerId, cardName);
      commit({
        onSuccess: () => {
          if (!mountedRef.current) {
            return;
          }
          const stackNow = games.Selectors.getZone(store.getState(), gameId, playerId, ZoneName.STACK);
          const stackCardId = findMovedStackCardId(stackNow, existingStackIds, cardId, cardName);
          if (stackCardId == null) {
            return;
          }
          const why = findCastRestriction(
            store.getState(),
            gameId,
            { casterId: playerId, cardName, cardIds: [stackCardId, cardId] },
            lastMessageBefore,
            claimedNoticesRef.current,
          );
          if (why != null) {
            offerCastRefusal({ playerId, stackCardId, startZone, cardName, reason: why, commanderTaxBefore });
          }
        },
      }, play);
    },
    [gameId, store, commanderTaxOf, offerCastRefusal, mountedRef],
  );

  return {
    castRefusal,
    claimedNoticesRef,
    commanderTaxOf,
    offerCastRefusal,
    returnRefusedCast,
    keepRefusedCast,
    commitWatchingRestriction,
  };
}
