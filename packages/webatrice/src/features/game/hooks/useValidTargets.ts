import { useEffect, useMemo, useRef, useState } from 'react';

import { ZoneName } from '@autotrice/sockatrice';
import type { Response_ValidTargets } from '@autotrice/sockatrice/generated';

import { useValidTargetsCommands } from '../components/ui/GameBoardCell/useValidTargetsCommands';
import { makeCardKey, makePlayerKey, parseCardKey } from '../utils/CardRegistry/CardRegistryContext';
import { arrowCardAt } from './useArrowDrag';
import { useGameAccess } from './useGameAccess';
import { useValidTargetsFailure } from './useValidTargetsFailure';

/** The attribute the outline CSS keys off. Set on cards and players the server says are legal. */
export const VALID_TARGET_ATTR = 'data-valid-target';

/** Server status: OK. The legal lists are only meaningful for this status. */
const STATUS_OK = 0;

export interface ValidTargets {
  /** makeCardKey() of every card the server lists as a legal target. */
  cardKeys: ReadonlySet<string>;
  /** makeCardKey() of every card the server could not rule in or out (e.g. Ward, Protection, missing script). */
  unknownCardKeys: ReadonlySet<string>;
  /** makePlayerKey() of every player the server lists as a legal target. */
  playerKeys: ReadonlySet<string>;
  /** Formatted Ward costs keyed by makeCardKey(), for opponent-controlled battlefield cards in legal_cards. */
  wardCostsByCardKey: ReadonlyMap<string, readonly string[]>;
  /** Least number of targets the spell needs. */
  minTargets: number;
  /** Most number of targets it takes. */
  maxTargets: number;
  /** Human-readable target prompt from the server (empty when absent). */
  promptText: string;
  /** Canonical zone names scanned for card targets (empty for player-only targeting). */
  targetZones: readonly string[];
  /** Whether the same object may be picked more than once for this targeting clause. */
  allowDuplicateTargets: boolean;
}

/**
 * The server's target counts. They are proto2 options defaulting to one, and an older server's
 * answer omits them, so both fall back to 1; max never drops below min.
 */
export function targetCountsFromResponse(resp: Response_ValidTargets): { minTargets: number; maxTargets: number } {
  const { minTargets: rawMin = 1, maxTargets: rawMax = 1 } = resp as Response_ValidTargets & {
    minTargets?: number;
    maxTargets?: number;
  };
  const minTargets = Math.max(0, rawMin);
  return { minTargets, maxTargets: Math.max(minTargets, rawMax) };
}

/** Reduces a response to the keys and targeting metadata to highlight and display. Non-OK answers return null. */
export function validTargetsFromResponse(resp: Response_ValidTargets): ValidTargets | null {
  if (resp.status !== STATUS_OK) {
    return null;
  }
  const { minTargets, maxTargets } = targetCountsFromResponse(resp);
  const cardKeys = new Set<string>();
  const wardCostsByCardKey = new Map<string, readonly string[]>();
  for (const c of resp.legalCards ?? []) {
    const key = makeCardKey(c.playerId, c.zone || ZoneName.TABLE, c.cardId);
    cardKeys.add(key);
    if (c.wardCosts && c.wardCosts.length > 0) {
      wardCostsByCardKey.set(key, [...c.wardCosts]);
    }
  }
  const unknownCardKeys = new Set(
    (resp.unknownCards ?? []).map((c) => makeCardKey(c.playerId, c.zone || ZoneName.TABLE, c.cardId)),
  );
  return {
    cardKeys,
    unknownCardKeys,
    playerKeys: new Set((resp.legalPlayerIds ?? []).map(makePlayerKey)),
    wardCostsByCardKey,
    minTargets,
    maxTargets,
    promptText: resp.promptText ?? '',
    targetZones: resp.targetZones ? [...resp.targetZones] : [],
    allowDuplicateTargets: Boolean(resp.allowDuplicateTargets),
  };
}

function queryableSource(key: string | null, localPlayerId: number | undefined) {
  const card = key ? parseCardKey(key) : null;
  if (!card || card.playerId !== localPlayerId) {
    return null;
  }
  // The server only evaluates the requester's own spell on the stack or in hand.
  return card.zone === ZoneName.STACK || card.zone === ZoneName.HAND ? card : null;
}

/** Key of the local player's stack item under the pointer, or null. */
function useHoveredStackKey(): string | null {
  const [key, setKey] = useState<string | null>(null);
  useEffect(() => {
    const onOver = (e: MouseEvent) => {
      const card = e.target instanceof Element ? arrowCardAt(e.target) : null;
      setKey(card && card.zone === ZoneName.STACK ? makeCardKey(card.playerId, card.zone, card.cardId) : null);
    };
    document.addEventListener('mouseover', onOver);
    return () => document.removeEventListener('mouseover', onOver);
  }, []);
  return key;
}

/**
 * Asks the server for the valid targets of the spell being aimed (an arrow dragged or picked from
 * it) or hovered on the stack, and returns them. Returns null whenever neither is happening, so
 * nothing stays highlighted. Advisory only: nothing here restricts what the player may target.
 */
export function useValidTargets(
  gameId: number | undefined,
  aimingKey: string | null,
  prefetched?: ValidTargets | null,
): ValidTargets | null {
  const queryValidTargets = useValidTargetsCommands();
  const reportFailure = useValidTargetsFailure();
  const { localPlayerId } = useGameAccess(gameId);
  const hoveredStackKey = useHoveredStackKey();
  const [result, setResult] = useState<ValidTargets | null>(null);
  // The source whose refusal was already reported, so a repeated error for the same aim does not
  // stack toasts. Cleared when the source changes or a later answer succeeds.
  const reportedSource = useRef<string | null>(null);

  const aimedSource = useMemo(() => queryableSource(aimingKey, localPlayerId), [aimingKey, localPlayerId]);
  const source = useMemo(
    () => aimedSource ?? queryableSource(hoveredStackKey, localPlayerId),
    [aimedSource, hoveredStackKey, localPlayerId],
  );
  const sourceCardId = source?.cardId;
  const sourceZone = source?.zone;
  const sourceKey = source ? makeCardKey(source.playerId, source.zone, source.cardId) : null;
  // Only an arrow dragged or picked from the card is an explicit aim; hover queries are advisory.
  const explicitAim = aimedSource != null;
  const usePrefetched = explicitAim && prefetched != null;

  useEffect(() => {
    if (usePrefetched) {
      reportedSource.current = null;
      setResult(null);
      return undefined;
    }
    if (gameId == null || sourceCardId == null || sourceZone == null || sourceKey == null) {
      setResult(null);
      return undefined;
    }
    let active = true;
    queryValidTargets(
      gameId,
      { cardId: sourceCardId, zone: sourceZone },
      (resp) => {
        if (!active) {
          return;
        }
        if (resp.status === STATUS_OK) {
          reportedSource.current = null;
        }
        setResult(validTargetsFromResponse(resp));
      },
      () => {
        if (!active) {
          return;
        }
        setResult(null);
        if (!explicitAim || reportedSource.current === sourceKey) {
          return;
        }
        reportedSource.current = sourceKey;
        reportFailure();
      },
    );
    return () => {
      // Invalidate the in-flight answer once the source changes or the aim ends.
      active = false;
      setResult(null);
      if (reportedSource.current === sourceKey) {
        reportedSource.current = null;
      }
    };
  }, [usePrefetched, queryValidTargets, reportFailure, gameId, sourceCardId, sourceZone, sourceKey, explicitAim]);

  return usePrefetched ? prefetched : result;
}

/** Marks the legal cards and players in the DOM (see `.valid-target-outline` in index.css). */
export function useValidTargetOutline(targets: ValidTargets | null): void {
  useEffect(() => {
    if (!targets) {
      return undefined;
    }
    const marked: Element[] = [];
    for (const key of targets.cardKeys) {
      const card = parseCardKey(key);
      if (card) {
        document
          .querySelectorAll(
            `[data-card-id="${card.cardId}"][data-card-owner="${card.playerId}"][data-card-zone="${CSS.escape(card.zone)}"]`,
          )
          .forEach((el) => marked.push(el));
      }
    }
    for (const key of targets.playerKeys) {
      document
        .querySelectorAll(`[data-arrow-target-player-id="${CSS.escape(key.slice('player:'.length))}"]`)
        .forEach((el) => marked.push(el));
    }
    marked.forEach((el) => el.setAttribute(VALID_TARGET_ATTR, ''));
    return () => marked.forEach((el) => el.removeAttribute(VALID_TARGET_ATTR));
  }, [targets]);
}
