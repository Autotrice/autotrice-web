import { useEffect, useMemo, useRef, useState } from 'react';

import { ZoneName } from '@autotrice/sockatrice';
import type {
  Response_ValidTargets,
  Response_ValidTargets_TargetSlot,
} from '@autotrice/sockatrice/generated';

import { useValidTargetsCommands } from '../components/ui/GameBoardCell/useValidTargetsCommands';
import { makeCardKey, makePlayerKey, parseCardKey } from '../utils/CardRegistry/CardRegistryContext';
import { arrowCardAt } from './useArrowDrag';
import { useGameAccess } from './useGameAccess';
import { useValidTargetsFailure } from './useValidTargetsFailure';

/** The attribute the outline CSS keys off. Set on cards and players the server says are legal. */
export const VALID_TARGET_ATTR = 'data-valid-target';
/** Set on cards whose legality the server could not prove or rule out. */
export const UNKNOWN_TARGET_ATTR = 'data-unknown-target';
/** Set on cards and players currently picked during a pending target selection. */
export const SELECTED_TARGET_ATTR = 'data-selected-target';
/** Set on legal cards that carry a Ward cost. */
export const WARD_TARGET_ATTR = 'data-ward-target';
/** Human-readable Ward cost label displayed via CSS `::after` on warded legal targets. */
export const WARD_COST_ATTR = 'data-ward-cost';

const ALL_TARGET_ATTRS = [
  VALID_TARGET_ATTR,
  UNKNOWN_TARGET_ATTR,
  SELECTED_TARGET_ATTR,
  WARD_TARGET_ATTR,
  WARD_COST_ATTR,
] as const;

function elementsForCardKey(key: string): NodeListOf<Element> | null {
  const card = parseCardKey(key);
  if (!card) {
    return null;
  }
  return document.querySelectorAll(
    `[data-card-id="${card.cardId}"][data-card-owner="${card.playerId}"][data-card-zone="${CSS.escape(card.zone)}"]`,
  );
}

function elementsForPlayerKey(key: string): NodeListOf<Element> | null {
  if (!key.startsWith('player:')) {
    return null;
  }
  return document.querySelectorAll(
    `[data-arrow-target-player-id="${CSS.escape(key.slice('player:'.length))}"]`,
  );
}

function elementsForTargetKey(key: string): NodeListOf<Element> | null {
  return key.startsWith('player:') ? elementsForPlayerKey(key) : elementsForCardKey(key);
}

function clearTargetAttrs(el: Element): void {
  for (const attr of ALL_TARGET_ATTRS) {
    el.removeAttribute(attr);
  }
}

function formatWardCost(costs: readonly string[]): string {
  return `Ward ${costs.join(', ')}`;
}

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
  /** Whether objects chosen in earlier slots must be excluded for this slot (`TargetUnique$ True`). */
  targetUnique?: boolean;
  /** Per-link targeting slots for chained or cast-mode modal spells. */
  slots?: readonly ValidTargets[];
}

function clampTargetCounts(rawMin = 1, rawMax = 1): { minTargets: number; maxTargets: number } {
  const minTargets = Math.max(0, rawMin);
  return { minTargets, maxTargets: Math.max(minTargets, rawMax) };
}

/**
 * The server's target counts. They are proto2 options defaulting to one, and an older server's
 * answer omits them, so both fall back to 1; max never drops below min.
 */
export function targetCountsFromResponse(resp: Response_ValidTargets): { minTargets: number; maxTargets: number } {
  const { minTargets, maxTargets } = resp as Response_ValidTargets & {
    minTargets?: number;
    maxTargets?: number;
  };
  return clampTargetCounts(minTargets, maxTargets);
}

/** Maps a single server TargetSlot to its ValidTargets snapshot. */
export function validTargetsFromSlot(slot: Response_ValidTargets_TargetSlot): ValidTargets {
  const { minTargets: rawMin, maxTargets: rawMax } = slot as Response_ValidTargets_TargetSlot & {
    minTargets?: number;
    maxTargets?: number;
  };
  const { minTargets, maxTargets } = clampTargetCounts(rawMin, rawMax);
  const cardKeys = new Set<string>();
  const wardCostsByCardKey = new Map<string, readonly string[]>();
  for (const c of slot.legalCards ?? []) {
    const key = makeCardKey(c.playerId, c.zone || ZoneName.TABLE, c.cardId);
    cardKeys.add(key);
    if (c.wardCosts && c.wardCosts.length > 0) {
      wardCostsByCardKey.set(key, [...c.wardCosts]);
    }
  }
  const unknownCardKeys = new Set(
    (slot.unknownCards ?? []).map((c) => makeCardKey(c.playerId, c.zone || ZoneName.TABLE, c.cardId)),
  );
  return {
    cardKeys,
    unknownCardKeys,
    playerKeys: new Set((slot.legalPlayerIds ?? []).map(makePlayerKey)),
    wardCostsByCardKey,
    minTargets,
    maxTargets,
    promptText: slot.promptText ?? '',
    targetZones: slot.targetZones ? [...slot.targetZones] : [],
    allowDuplicateTargets: Boolean(slot.allowDuplicateTargets),
    targetUnique: Boolean(slot.targetUnique),
  };
}

/** Returns true when `key` is in the slot's legal cards, unknown cards, or legal players. */
export function validTargetsAccepts(targets: ValidTargets, key: string): boolean {
  return targets.cardKeys.has(key) || targets.unknownCardKeys.has(key) || targets.playerKeys.has(key);
}

/** Reduces a response to the keys and targeting metadata to highlight and display. Non-OK answers return null. */
export function validTargetsFromResponse(resp: Response_ValidTargets): ValidTargets | null {
  if (resp.status !== STATUS_OK) {
    return null;
  }
  if (resp.targetSlots && resp.targetSlots.length > 0) {
    const slots = resp.targetSlots.map(validTargetsFromSlot);
    return { ...slots[0], slots };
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
  const single: ValidTargets = {
    cardKeys,
    unknownCardKeys,
    playerKeys: new Set((resp.legalPlayerIds ?? []).map(makePlayerKey)),
    wardCostsByCardKey,
    minTargets,
    maxTargets,
    promptText: resp.promptText ?? '',
    targetZones: resp.targetZones ? [...resp.targetZones] : [],
    allowDuplicateTargets: Boolean(resp.allowDuplicateTargets),
    targetUnique: false,
  };
  return { ...single, slots: [single] };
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

function nodeHasTarget(node: Node, selector: string): boolean {
  return node instanceof Element && (node.matches(selector) || node.querySelector(selector) !== null);
}

function hasTargetMutation(records: readonly MutationRecord[], selector: string): boolean {
  for (const record of records) {
    for (const node of record.addedNodes) {
      if (nodeHasTarget(node, selector)) {
        return true;
      }
    }
    for (const node of record.removedNodes) {
      if (nodeHasTarget(node, selector)) {
        return true;
      }
    }
  }
  return false;
}

function targetWatchSelector(targets: ValidTargets | null, pickedKeys?: ReadonlySet<string>): string | null {
  let needsCards = Boolean(targets && (targets.cardKeys.size > 0 || targets.unknownCardKeys.size > 0));
  let needsPlayers = Boolean(targets && targets.playerKeys.size > 0);
  if (pickedKeys && (!needsCards || !needsPlayers)) {
    for (const key of pickedKeys) {
      if (key.startsWith('player:')) {
        needsPlayers = true;
      } else {
        needsCards = true;
      }
      if (needsCards && needsPlayers) {
        break;
      }
    }
  }
  if (needsCards && needsPlayers) {
    return '[data-card-id],[data-arrow-target-player-id]';
  }
  if (needsCards) {
    return '[data-card-id]';
  }
  return needsPlayers ? '[data-arrow-target-player-id]' : null;
}

/** Marks legal, unknown, warded, and currently selected targets in the DOM and stays synced as nodes mount. */
export function useValidTargetOutline(
  targets: ValidTargets | null,
  pickedKeys?: ReadonlySet<string>,
): void {
  useEffect(() => {
    const watchSelector = targetWatchSelector(targets, pickedKeys);
    if (!watchSelector) {
      return undefined;
    }
    const marked = new Set<Element>();
    const apply = () => {
      marked.forEach(clearTargetAttrs);
      marked.clear();

      if (targets) {
        for (const key of targets.cardKeys) {
          elementsForCardKey(key)?.forEach((el) => {
            el.setAttribute(VALID_TARGET_ATTR, '');
            marked.add(el);
          });
        }
        for (const key of targets.playerKeys) {
          elementsForPlayerKey(key)?.forEach((el) => {
            el.setAttribute(VALID_TARGET_ATTR, '');
            marked.add(el);
          });
        }
        for (const key of targets.unknownCardKeys) {
          elementsForCardKey(key)?.forEach((el) => {
            el.setAttribute(UNKNOWN_TARGET_ATTR, '');
            marked.add(el);
          });
        }
        for (const [key, costs] of targets.wardCostsByCardKey) {
          if (!targets.cardKeys.has(key) || costs.length === 0) {
            continue;
          }
          const label = formatWardCost(costs);
          elementsForCardKey(key)?.forEach((el) => {
            el.setAttribute(WARD_TARGET_ATTR, '');
            el.setAttribute(WARD_COST_ATTR, label);
            marked.add(el);
          });
        }
      }

      if (pickedKeys) {
        for (const key of pickedKeys) {
          elementsForTargetKey(key)?.forEach((el) => {
            el.setAttribute(SELECTED_TARGET_ATTR, '');
            marked.add(el);
          });
        }
      }
    };

    let rafId: number | null = null;
    const scheduleApply = () => {
      if (rafId != null) {
        return;
      }
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        apply();
      });
    };

    apply();
    // Observe document.body so portal-rendered dialogs (e.g. ZoneViewDialog) are marked too,
    // but only schedule a frame when added/removed nodes actually touch card or player markers.
    const observer = new MutationObserver((records) => {
      if (hasTargetMutation(records, watchSelector)) {
        scheduleApply();
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });

    return () => {
      observer.disconnect();
      if (rafId != null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
      marked.forEach(clearTargetAttrs);
      marked.clear();
    };
  }, [targets, pickedKeys]);
}
