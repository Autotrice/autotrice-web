import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { shallowEqual, useStore } from 'react-redux';

import { ZoneName } from '@autotrice/sockatrice';
import { games } from '@autotrice/data';
import { usePushToast } from '@app/components';
import { usePreference } from '@app/hooks';
import { useAppSelector, type RootState } from '@app/store';

import { useValidTargetsCommands } from '../components/ui/GameBoardCell/useValidTargetsCommands';
import { isTriggerOfferCard } from '../components/ui/SharedStack/stackTriggers';
import { makeCardKey } from '../utils/CardRegistry/CardRegistryContext';
import { useGameAccess } from './useGameAccess';
import type { PendingTargetPicker } from './usePendingTarget';
import { arrowTargetKey } from './useArrowDrag';
import { validTargetsAccepts, validTargetsFromResponse } from './useValidTargets';
import { useValidTargetsFailure } from './useValidTargetsFailure';

/** Server status: OK. The legal lists are only meaningful for this status. */
const STATUS_OK = 0;
/**
 * Server status: the spell has no targeted effect, such as a creature, artifact or other permanent
 * spell. A definite answer that there is nothing to aim, not a failed check.
 */
const STATUS_NO_TARGETS = 2;
const MODAL_DIALOG = '.MuiDialog-root';

const isModalDialog = (node: Node) =>
  node instanceof Element && (node.matches(MODAL_DIALOG) || node.querySelector(MODAL_DIALOG) != null);

export interface UseAutoTargetOnCastArgs {
  gameId: number | undefined;
  pendingTarget: PendingTargetPicker;
  /** True while an arrow is being dragged from a card. */
  dragActive: boolean;
  readOnly?: boolean;
}

/** Tracks whether a pointer button is held anywhere, which also covers card drags. */
function usePointerHeld() {
  const held = useRef(false);
  useEffect(() => {
    const down = () => {
      held.current = true;
    };
    const up = () => {
      held.current = false;
    };
    window.addEventListener('pointerdown', down, true);
    window.addEventListener('pointerup', up, true);
    window.addEventListener('pointercancel', up, true);
    window.addEventListener('blur', up);
    return () => {
      window.removeEventListener('pointerdown', down, true);
      window.removeEventListener('pointerup', up, true);
      window.removeEventListener('pointercancel', up, true);
      window.removeEventListener('blur', up);
    };
  }, []);
  return held;
}

/**
 * When the local player's own spell or ability lands on their stack, asks the server whether it has
 * legal targets and, if so, starts a click-to-target pick from it, limited to those targets and to
 * the server's target counts. A spell that takes no targets starts nothing. Cards already on the
 * stack when the game (or seat) is first seen are ignored.
 */
export function useAutoTargetOnCast({ gameId, pendingTarget, dragActive, readOnly }: UseAutoTargetOnCastArgs): void {
  const { t } = useTranslation();
  const pushToast = usePushToast();
  const preference = usePreference('autoTargetOnCast');
  const { localPlayerId, canAct } = useGameAccess(gameId);
  const store = useStore<RootState>();
  const queryValidTargets = useValidTargetsCommands();
  const reportFailure = useValidTargetsFailure();
  const enabled = preference && !readOnly && canAct && gameId != null && localPlayerId != null;

  const order = useAppSelector(
    (state) => (gameId != null && localPlayerId != null
      ? games.Selectors.getZone(state, gameId, localPlayerId, ZoneName.STACK)?.order
      : undefined),
    shallowEqual,
  );
  const hasPrompt = useAppSelector((state) => gameId != null && games.Selectors.getServerPrompt(state, gameId) != null);

  const pendingRef = useRef(pendingTarget);
  pendingRef.current = pendingTarget;
  const dragRef = useRef(dragActive);
  dragRef.current = dragActive;
  const pointerHeld = usePointerHeld();

  const seen = useRef<Set<number>>(new Set());
  const seededFor = useRef<string | null>(null);
  // Cards whose refused query was already reported, so retries do not stack toasts.
  const reportedFailures = useRef<Set<number>>(new Set());
  const token = useRef(0);
  const alive = useRef(true);
  const autoStarted = useRef<string | null>(null);
  // Our trigger offers that waited for the trigger ordering list instead of starting targeting on arrival.
  const deferredTriggers = useRef<Set<number>>(new Set());

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  // Dropping the token invalidates every in-flight answer once the hook is switched off.
  useEffect(() => () => {
    token.current += 1;
  }, [enabled]);

  useEffect(() => {
    if (gameId == null || localPlayerId == null || order === undefined) {
      seededFor.current = null;
      seen.current = new Set();
      reportedFailures.current = new Set();
      deferredTriggers.current = new Set();
      token.current += 1;
      return;
    }
    const seedKey = `${gameId}:${localPlayerId}`;
    if (seededFor.current !== seedKey) {
      seededFor.current = seedKey;
      seen.current = new Set<number>(order);
      reportedFailures.current = new Set();
      deferredTriggers.current = new Set();
      token.current += 1;
      return;
    }
    const current = new Set<number>(order);
    const added = order.filter((id) => !seen.current.has(id));
    seen.current = current;
    for (const id of deferredTriggers.current) {
      if (!current.has(id)) {
        deferredTriggers.current.delete(id);
      }
    }
    if (!enabled) {
      return;
    }
    const stackZone = games.Selectors.getZone(store.getState(), gameId, localPlayerId, ZoneName.STACK);
    const offersOnStack = stackZone
      ? stackZone.order.filter((id) => isTriggerOfferCard(stackZone.byId[id] ?? {}))
      : [];
    // Several of our triggers at once are ordered first: their targeting starts from the ordering list.
    const candidates = added.filter((id) => {
      const card = stackZone?.byId[id];
      if (card && isTriggerOfferCard(card)) {
        if (offersOnStack.length >= 2) {
          deferredTriggers.current.add(id);
          return false;
        }
        deferredTriggers.current.delete(id);
      }
      return true;
    });
    // The last deferred trigger still waiting after the others resolved or were declined targets as usual.
    if (offersOnStack.length === 1) {
      const only = offersOnStack[0];
      if (deferredTriggers.current.has(only) && !candidates.includes(only)) {
        deferredTriggers.current.delete(only);
        candidates.push(only);
      }
    }
    for (const cardId of candidates) {
      const mine = ++token.current;
      const reportOnce = (responseCode: number) => {
        if (reportedFailures.current.has(cardId)) {
          return;
        }
        reportedFailures.current.add(cardId);
        reportFailure(responseCode);
      };
      queryValidTargets(
        gameId,
        { cardId, zone: ZoneName.STACK },
        (resp) => {
          if (!alive.current || mine !== token.current) {
            return;
          }
          if (resp.status === STATUS_NO_TARGETS) {
            return;
          }
          if (resp.status !== STATUS_OK) {
            reportOnce(resp.status);
            return;
          }
          const targets = validTargetsFromResponse(resp);
          if (!targets) {
            return;
          }
          const slots = targets.slots && targets.slots.length > 0 ? targets.slots : [targets];
          if (slots.every((s) => s.maxTargets === 0)) {
            return;
          }
          const state = store.getState();
          const zone = games.Selectors.getZone(state, gameId, localPlayerId, ZoneName.STACK);
          const card = zone?.byId[cardId];
          if (!zone || !zone.order.includes(cardId)) {
            return;
          }
          if (card && isTriggerOfferCard(card)) {
            const liveOffers = zone.order.filter((id) => isTriggerOfferCard(zone.byId[id] ?? {}));
            if (liveOffers.length >= 2) {
              deferredTriggers.current.add(cardId);
              return;
            }
          }
          const hasAnyTargets = slots.some(
            (s) => s.cardKeys.size + s.playerKeys.size + s.unknownCardKeys.size > 0,
          );
          if (!hasAnyTargets) {
            if (slots.some((s) => s.minTargets > 0)) {
              const cardName = card?.name || t('AutoTargetOnCast.thisSpell');
              pushToast(t('AutoTargetOnCast.noLegalTargets', { card: cardName }), {
                severity: 'info',
                sessionScoped: true,
              });
            }
            return;
          }
          if (pendingRef.current.pending || dragRef.current || pointerHeld.current) {
            return;
          }
          if (games.Selectors.getServerPrompt(state, gameId) || document.querySelector(MODAL_DIALOG)) {
            return;
          }
          const game = games.Selectors.getGame(state, gameId);
          const aimed = Object.keys(game?.players ?? {}).some((pid) =>
            Object.values(games.Selectors.getArrows(state, gameId, Number(pid))).some((a) =>
              a.startPlayerId === localPlayerId && a.startZone === ZoneName.STACK && a.startCardId === cardId));
          if (aimed) {
            return;
          }
          autoStarted.current = makeCardKey(localPlayerId, ZoneName.STACK, cardId);
          // Only the targets the server listed (or could not rule out) take the click, so a click
          // on anything else, such as a land to tap for mana, still does what it normally does.
          pendingRef.current.startArrow(
            { playerId: localPlayerId, zone: ZoneName.STACK, cardId, name: card?.name ?? '' },
            (target) => validTargetsAccepts(targets, arrowTargetKey(target)),
            { min: targets.minTargets, max: targets.maxTargets },
            targets,
          );
        },
        () => {
          if (!alive.current || mine !== token.current) {
            return;
          }
          reportOnce(0);
        },
      );
    }
  }, [order, gameId, localPlayerId, enabled, queryValidTargets, reportFailure, store, pointerHeld, pushToast, t]);

  const pending = pendingTarget.pending;
  const pendingKey = pending
    ? makeCardKey(pending.source.playerId, pending.source.zone, pending.source.cardId)
    : null;
  const ownPick = pendingKey != null && pendingKey === autoStarted.current;
  const sourceOnStack = ownPick && order != null && localPlayerId != null
    && order.includes(pending!.source.cardId);

  useEffect(() => {
    if (!pendingKey || pendingKey !== autoStarted.current) {
      autoStarted.current = null;
    }
  }, [pendingKey]);

  useEffect(() => {
    if (ownPick && (hasPrompt || !sourceOnStack)) {
      pendingRef.current.cancel();
    }
  }, [ownPick, hasPrompt, sourceOnStack]);

  useEffect(() => {
    if (!ownPick) {
      return undefined;
    }
    // MUI portals every dialog straight into <body>, so only <body>'s own children are watched: changes deeper in
    // the page (hovers, tooltips' contents, timers, chat rows) never wake this, and no query runs over the document.
    const observer = new MutationObserver((records) => {
      if (records.some((record) => Array.from(record.addedNodes).some(isModalDialog))) {
        pendingRef.current.cancel();
      }
    });
    observer.observe(document.body, { childList: true });
    return () => observer.disconnect();
  }, [ownPick]);
}
