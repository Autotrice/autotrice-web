import { memo, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { games, type Enriched } from '@autotrice/data';
import { useAppDispatch, useAppSelector } from '@app/store';

import { setBoardPick } from '../../../../hooks/boardPickStore';
import { useLocalIdentity } from '../../../../hooks/useLocalIdentity';
import { useSagaSacrificeCommand } from '../../GameBoardCell/useCommanderCommands';
import { KEY_SURFACE_MANA_CHOICE, useDecisionDock, useTopSurfaceKeys } from '../../../ActionRail/DecisionDock';
import { useOptionalPendingTargetContext } from '../../PendingTargetContext';
import { useGameId } from '../../GameIdContext';
import { useGameActionsLocked } from '../../GameReadOnlyContext';
import type { RadialRect } from '../radialGeometry';
import type { RadialMenuController, RadialOption, RadialStep } from '../radialMenu.types';
import {
  sagaDecisionKey,
  type RequiredDecisionStore,
} from './requiredDecisions';
import type { RadialCardRef } from './radialSources';
import { useSeatDecisionList, type SeatDecision, type SeatDecisionStore } from './seatDecisions';

type BoardPickItems = readonly { optionId: string; cardId: number; badge?: number }[];

const onBoardItems = (pick: NonNullable<SeatDecision['boardPick']>): BoardPickItems =>
  pick.items.filter((item) => findCardElement({ playerId: pick.owner, zone: 'table', cardId: item.cardId }));
const onBoardSig = (pick: NonNullable<SeatDecision['boardPick']>) => onBoardItems(pick).map((item) => item.optionId).join('|');

const NO_SAGAS: readonly Enriched.SagaSacrificeOffer[] = [];
const NO_KEYS: ReadonlySet<string> = new Set();
const YES = 'yes';
const NO = 'no';

/** One pending question about one card, in the order the action rail lists them. */
interface Decision {
  key: string;
  card: RadialCardRef;
  step: RadialStep;
  /** Runs the same command (or dismissal) as the rail's button for this answer. */
  answer: (optionId: string) => void;
  /** Asked by the local seat from its own queue: always answerable, never held back after an answer. */
  seat?: SeatDecision;
}

interface Shown {
  key: string;
  element: Element;
  rect: RadialRect;
  /** The step it was opened with: a changed step for the same question (Skip all appearing) reopens it. */
  step: RadialStep;
  /** The board-pick options that were left off the pop-out; a different set reopens it. */
  sig: string;
}

const BOARD_CARD_SELECTOR = '[data-card-id]';
const RADIAL_MENU_SELECTOR = '[data-radial-menu]';

function nodeHasBoardCard(node: Node): boolean {
  return node instanceof Element
    && !node.matches(RADIAL_MENU_SELECTOR)
    && (node.matches(BOARD_CARD_SELECTOR) || node.querySelector(BOARD_CARD_SELECTOR) !== null);
}

function hasCardListMutation(records: readonly MutationRecord[]): boolean {
  for (const record of records) {
    if (record.target instanceof Element && record.target.closest(RADIAL_MENU_SELECTOR)) {
      continue;
    }
    for (const node of record.addedNodes) {
      if (nodeHasBoardCard(node)) {
        return true;
      }
    }
    for (const node of record.removedNodes) {
      if (nodeHasBoardCard(node)) {
        return true;
      }
    }
  }
  return false;
}

/** How long an answered decision stays off the rail before it may come back (the command failed if it is still pending). */
const ANSWER_GRACE_MS = 3000;
/** How often a shown Saga pop-out checks that its card has not moved (no event reports a plain reflow). */
const FOLLOW_INTERVAL_MS = 250;

/**
 * The card's element on this board: connected, laid out (a hidden copy has no size), not inside a pop-out, and
 * preferring the game board's own container over a copy elsewhere in the page.
 */
function findCardElement(card: RadialCardRef): Element | null {
  const matches = document.querySelectorAll(
    `[data-card-id="${CSS.escape(String(card.cardId))}"][data-card-owner="${CSS.escape(String(card.playerId))}"]`
    + `[data-card-zone="${CSS.escape(card.zone)}"]`,
  );
  const usable = [...matches].filter((element) => {
    const { width, height } = element.getBoundingClientRect();
    return element.isConnected && width > 0 && height > 0 && !element.closest('[data-radial-menu]');
  });
  return usable.find((element) => element.closest('[data-testid="game-container"]')) ?? usable[0] ?? null;
}

const inViewport = (rect: RadialRect) =>
  rect.left < window.innerWidth && rect.top < window.innerHeight && rect.left + rect.width > 0 && rect.top + rect.height > 0;

/**
 * Where a seat's question shows, so it is never unanswerable: its card (scrolled into view when it is on the board
 * but off screen), else the player's board (the card is in a hidden or collapsed zone), else the game's container,
 * else the middle of the window.
 */
function seatAnchor(decision: SeatDecision): { element: Element | null; rect: RadialRect } {
  const card = findCardElement(decision.card);
  if (card) {
    if (!inViewport(rectOf(card)) && typeof card.scrollIntoView === 'function') {
      card.scrollIntoView({ block: 'center', inline: 'center' });
    }
    return { element: card, rect: rectOf(card) };
  }
  const board = document.querySelector(`[data-player-seat="${CSS.escape(String(decision.boardPlayerId))}"]`)
    ?? document.querySelector('[data-testid="game-container"]');
  const boardRect = board ? rectOf(board) : null;
  if (board && boardRect && boardRect.width > 0 && boardRect.height > 0) {
    // The menu is drawn around a card-sized box in the middle of the board.
    const size = Math.min(120, boardRect.width, boardRect.height);
    return {
      element: board,
      rect: {
        left: boardRect.left + (boardRect.width - size) / 2,
        top: boardRect.top + (boardRect.height - size) / 2,
        width: size,
        height: size,
      },
    };
  }
  return { element: null, rect: { left: window.innerWidth / 2 - 40, top: window.innerHeight / 2 - 60, width: 80, height: 120 } };
}

function rectOf(element: Element): RadialRect {
  const { left, top, width, height } = element.getBoundingClientRect();
  return { left, top, width, height };
}

const sameRect = (a: RadialRect, b: RadialRect) =>
  a.left === b.left && a.top === b.top && a.width === b.width && a.height === b.height;

export interface RequiredDecisionPopOutsProps {
  store: RequiredDecisionStore;
  /** The local seat's own questions (mana choices, tap abilities), asked on the card whatever the activation mode. */
  seatStore?: SeatDecisionStore | null;
  /** The stable half of the radial controller: this never re-renders while a menu is dragged around. */
  open: RadialMenuController<RadialCardRef>['open'];
  dismiss: RadialMenuController<RadialCardRef>['dismiss'];
  /** A gesture's pop-out is open: the question waits on the rail rather than interrupting it. */
  busy: boolean;
}

/**
 * Shows the local player's pending Saga-sacrifice questions as required pop-outs on the card they
 * are about, one at a time. The questions are read from the game store (nothing is copied), and a question whose card
 * has no element on screen (hidden zone, collapsed pile, another view) is left to the action rail. The rail hides an
 * item only while its pop-out is showing (`store`). Renders nothing itself.
 */
function RequiredDecisionPopOuts({ store, seatStore = null, open, dismiss, busy }: RequiredDecisionPopOutsProps) {
  const { t } = useTranslation();
  const gameId = useGameId();
  const readOnly = useGameActionsLocked();
  const dispatch = useAppDispatch();
  const { localPlayerId, isSpectator } = useLocalIdentity();
  const sacrifice = useSagaSacrificeCommand(localPlayerId);
  const game = useAppSelector((state) => (gameId != null ? games.Selectors.getGame(state, gameId) : undefined));
  const sagas = useAppSelector((state) =>
    gameId != null ? games.Selectors.getSagaSacrifices(state, gameId) : NO_SAGAS,
  );
  const automated = game?.info.automateCardEffects ?? false;
  const seatDecisions = useSeatDecisionList(seatStore);
  const dock = useDecisionDock();
  const picking = useOptionalPendingTargetContext()?.pending != null;
  // The cost panel goes first, and a target or arrow pick hides the question until it ends.
  const seatBlocked = picking || (dock?.costPanelOpen ?? false);

  // The same gates the rail's banners apply, so a question never shows in both places or neither.
  const decisions = useMemo<Decision[]>(() => {
    if (gameId == null || localPlayerId == null || readOnly || isSpectator) {
      return [];
    }
    const list: Decision[] = seatDecisions.map((seat) => ({
      key: seat.key, card: seat.card, step: seat.step, answer: seat.answer, seat,
    }));
    if (automated && sacrifice) {
      for (const offer of sagas) {
        list.push({
          key: sagaDecisionKey(offer),
          card: { playerId: localPlayerId, zone: 'table', cardId: offer.cardId },
          step: {
            caption: t('RequiredDecision.saga', { card: offer.cardName }),
            options: [
              { id: YES, chip: true, label: t('SagaSacrificeBanner.sacrifice', { card: offer.cardName }), icon: null },
              { id: NO, chip: true, label: t('SagaSacrificeBanner.dismiss', { card: offer.cardName }), icon: null },
            ],
          },
          answer: (optionId) => {
            if (optionId === YES) {
              sacrifice(offer.cardId);
            } else {
              dispatch(games.Actions.sagaSacrificeDismissed({ gameId, cardId: offer.cardId }));
            }
          },
        });
      }
    }
    return list;
  }, [
    gameId, localPlayerId, readOnly, isSpectator, automated, sacrifice, sagas, dispatch, t, seatDecisions,
  ]);

  // Answered here but not yet gone from the store (the server has not confirmed): never asked twice. This only
  // suppresses; whether a decision is pending is always read from the store.
  const [answered, setAnswered] = useState<ReadonlySet<string>>(NO_KEYS);
  useEffect(() => {
    if (answered.size === 0) {
      return;
    }
    const live = new Set(decisions.map((decision) => decision.key));
    const kept = [...answered].filter((key) => live.has(key));
    if (kept.length !== answered.size) {
      setAnswered(kept.length === 0 ? NO_KEYS : new Set(kept));
    }
  }, [decisions, answered]);

  // Answered decisions stay off the rail too until the server confirms; one still pending after the grace period
  // means the command failed, and the rail offers it again.
  const [held, setHeld] = useState<ReadonlySet<string>>(NO_KEYS);
  const graceTimers = useRef<Array<ReturnType<typeof setTimeout>>>([]);
  useEffect(() => () => graceTimers.current.forEach(clearTimeout), []);
  useEffect(() => {
    if (held.size === 0) {
      return;
    }
    const live = new Set(decisions.map((decision) => decision.key));
    const kept = [...held].filter((key) => live.has(key));
    if (kept.length !== held.size) {
      setHeld(kept.length === 0 ? NO_KEYS : new Set(kept));
    }
  }, [decisions, held]);

  // The anchor is looked up when the set of pending decisions changes or the layout does, never per render.
  const [layoutVersion, bumpLayout] = useReducer((version: number) => version + 1, 0);
  const waiting = decisions.length > 0;
  useEffect(() => {
    if (!waiting) {
      return undefined;
    }
    window.addEventListener('resize', bumpLayout);
    return () => window.removeEventListener('resize', bumpLayout);
  }, [waiting]);

  const decisionsRef = useRef(decisions);
  decisionsRef.current = decisions;
  const busyRef = useRef(busy);
  busyRef.current = busy;
  const seatBlockedRef = useRef(seatBlocked);
  seatBlockedRef.current = seatBlocked;
  const shownRef = useRef<Shown | null>(null);
  const retriedRef = useRef('');
  const [anchorElement, setAnchorElement] = useState<Element | null>(null);
  const [showingKey, setShowingKey] = useState<string | null>(null);
  // The options of the shown seat question that are answered by clicking their card on the board.
  const [boardItems, setBoardItems] = useState<{ seat: SeatDecision; items: BoardPickItems } | null>(null);
  useEffect(() => {
    store.set(showingKey === null ? [...held] : [showingKey, ...held]);
  }, [store, showingKey, held]);

  useEffect(() => {
    // A menu the player opened is never interrupted: the question stays on the rail until it closes. One that replaced
    // a yielding question (a Saga's) sends that question back to the rail.
    if (busy) {
      shownRef.current = null;
      setShowingKey(null);
      setAnchorElement(null);
      setBoardItems(null);
      return undefined;
    }
    let target: { decision: Decision; element: Element } | null = null;
    let targetRect: RadialRect | null = null;
    for (const decision of decisions) {
      if (answered.has(decision.key)) {
        continue;
      }
      if (decision.seat) {
        if (seatBlocked) {
          continue;
        }
        const anchor = seatAnchor(decision.seat);
        target = { decision, element: anchor.element ?? document.body };
        targetRect = anchor.rect;
        break;
      }
      const element = findCardElement(decision.card);
      if (element?.isConnected) {
        target = { decision, element };
        break;
      }
    }
    const current = shownRef.current;
    if (!target) {
      if (current) {
        shownRef.current = null;
        dismiss();
      }
      setShowingKey(null);
      setAnchorElement(null);
      setBoardItems(null);
      // A card element that mounts just after its decision arrives is found on the next frame (once per pending set).
      const pending = decisions.filter((decision) => !answered.has(decision.key)).map((decision) => decision.key).join('|');
      if (pending === '') {
        retriedRef.current = '';
        return undefined;
      }
      if (retriedRef.current === pending) {
        return undefined;
      }
      retriedRef.current = pending;
      const frame = requestAnimationFrame(bumpLayout);
      return () => cancelAnimationFrame(frame);
    }
    const rect = targetRect ?? rectOf(target.element);
    const { decision, element } = target;
    // A candidate with an element on screen is picked there; one without (a collapsed pile, another view) stays a chip.
    const pick = decision.seat?.boardPick;
    const onBoard: BoardPickItems = pick ? onBoardItems(pick) : [];
    const sig = onBoard.map((item) => item.optionId).join('|');
    if (
      current && current.key === decision.key && current.element === target.element && sameRect(current.rect, rect)
      && (!decision.seat || (current.step === decision.step && current.sig === sig))
    ) {
      return;
    }
    const hidden = new Set(onBoard.map((item) => item.optionId));
    const initial = hidden.size > 0
      ? { ...decision.step, options: decision.step.options.filter((option) => !hidden.has(option.id)) }
      : decision.step;
    if (current) {
      dismiss();
    }
    const opened = open(decision.card, rect, {
      initial,
      required: true,
      // A Saga's question must not block play that is still allowed: another card's pop-out replaces it.
      yields: !decision.seat,
      takeFocus: false,
      onPick: (option: RadialOption) => {
        shownRef.current = null;
        if (decision.seat) {
          // Re-derived from the seat's queue: the answer changes it, and the next question is a new key.
          decision.answer(option.id);
          // An answer the seat ignored (a target pick has the stack locked) leaves the same question pending with its
          // pop-out closed. Every seat answer changes its queue at once, so after the seat has re-rendered a question
          // still pending is looked up again and reopens; an answered one is gone and nothing reopens.
          graceTimers.current.push(setTimeout(bumpLayout, 0));
          return;
        }
        setAnswered((previous) => new Set(previous).add(decision.key));
        setHeld((previous) => new Set(previous).add(decision.key));
        graceTimers.current.push(setTimeout(() => {
          setHeld((previous) => {
            const next = new Set(previous);
            next.delete(decision.key);
            return next;
          });
        }, ANSWER_GRACE_MS));
        decision.answer(option.id);
      },
    });
    shownRef.current = opened ? { key: decision.key, element, rect, step: decision.step, sig } : null;
    setShowingKey(opened ? decision.key : null);
    setBoardItems(opened && decision.seat && onBoard.length > 0 ? { seat: decision.seat, items: onBoard } : null);
    setAnchorElement(opened ? element : null);
  }, [decisions, answered, layoutVersion, open, dismiss, busy, seatBlocked]);

  // The dialog's keys: colour letters, digits and Backspace answer the shown question.
  const shownSeat = decisions.find((decision) => decision.key === showingKey)?.seat;
  useTopSurfaceKeys(
    KEY_SURFACE_MANA_CHOICE,
    (e) => {
      const id = shownSeat?.keyOption?.(e) ?? null;
      if (id === null || !shownSeat) {
        return false;
      }
      shownSeat.answer(id);
      return true;
    },
    shownSeat !== undefined,
  );

  // The eligible cards are outlined and numbered on the board (the combat hints), every other card dimmed, and a click
  // on an eligible card answers. Any other click is left alone: it never answers or cancels the question.
  useEffect(() => {
    const pick = boardItems?.seat.boardPick;
    if (!boardItems || !pick) {
      return undefined;
    }
    const { seat, items } = boardItems;
    // At most one answer per opened pick: a second press before the queue has moved on does nothing. A question the
    // seat ignored comes back as a new pick (the layout bump below), which starts a fresh count.
    let answeredOnce = false;
    setBoardPick(gameId, { owner: pick.owner, cards: new Map(items.map((item) => [item.cardId, item.badge])) });
    const eligibleAt = (e: Event) => {
      const card = e.target instanceof Element ? e.target.closest('[data-card-id]') : null;
      if (!card || card.closest('[data-radial-menu]')) {
        return undefined;
      }
      if (card.getAttribute('data-card-owner') !== String(pick.owner) || card.getAttribute('data-card-zone') !== 'table') {
        return undefined;
      }
      return items.find((candidate) => String(candidate.cardId) === card.getAttribute('data-card-id'));
    };
    // The press that would start a drag, an arrow or a tap never reaches an eligible card: the click is its answer.
    const swallowPress = (e: Event) => {
      if (eligibleAt(e)) {
        e.stopPropagation();
      }
    };
    const onClick = (e: MouseEvent) => {
      const item = e.button === 0 ? eligibleAt(e) : undefined;
      if (!item) {
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      if (answeredOnce || busyRef.current || seatBlockedRef.current) {
        return;
      }
      answeredOnce = true;
      seat.answer(item.optionId);
      graceTimers.current.push(setTimeout(bumpLayout, 0));
    };
    // Enter and Space on a focused outlined card pick it for the sacrifice question instead of activating/tapping it.
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' && e.key !== ' ') {
        // Also suppress keyboard context-menu keys (ContextMenu key or Shift+F10) on an outlined card.
        const isCtxMenuKey = e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey);
        if (isCtxMenuKey) {
          const item = eligibleAt(e);
          if (item) {
            e.preventDefault();
            e.stopPropagation();
          }
        }
        return;
      }
      // Ignore modified Enter/Space or held key repeats so e.g. Shift+Enter or holding Enter won't trigger a pick.
      if (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey || e.repeat) {
        return;
      }
      const item = eligibleAt(e);
      if (!item) {
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      if (answeredOnce || busyRef.current || seatBlockedRef.current) {
        return;
      }
      answeredOnce = true;
      seat.answer(item.optionId);
      graceTimers.current.push(setTimeout(bumpLayout, 0));
    };
    // Right-click on an outlined card is suppressed so the context menu does not open while a pick question is active.
    const onContextMenu = (e: MouseEvent) => {
      if (eligibleAt(e)) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    const presses = ['pointerdown', 'mousedown', 'touchstart', 'dblclick'] as const;
    presses.forEach((type) => window.addEventListener(type, swallowPress, { capture: true }));
    window.addEventListener('click', onClick, { capture: true });
    window.addEventListener('keydown', onKeyDown, { capture: true });
    window.addEventListener('contextmenu', onContextMenu, { capture: true });
    return () => {
      presses.forEach((type) => window.removeEventListener(type, swallowPress, { capture: true }));
      window.removeEventListener('click', onClick, { capture: true });
      window.removeEventListener('keydown', onKeyDown, { capture: true });
      window.removeEventListener('contextmenu', onContextMenu, { capture: true });
      setBoardPick(gameId, null);
    };
  }, [boardItems, gameId]);

  // A card leaving the table (or a candidate's card arriving) changes which candidates are picked on the board: look
  // the pop-out up again. Only child-list changes are watched, and the lookup runs once per frame.
  const watchingPick = boardItems !== null;
  useEffect(() => {
    if (!watchingPick || typeof MutationObserver === 'undefined') {
      return undefined;
    }
    let frame = 0;
    const recheck = () => {
      frame = 0;
      const current = shownRef.current;
      const seat = decisionsRef.current.find((decision) => decision.key === current?.key)?.seat;
      const pick = seat?.boardPick;
      if (!current || !pick) {
        return;
      }
      if (onBoardSig(pick) !== current.sig) {
        bumpLayout();
      }
    };
    const observer = new MutationObserver((records) => {
      if (frame === 0 && hasCardListMutation(records)) {
        frame = requestAnimationFrame(recheck);
      }
    });
    const root = document.querySelector('[data-testid="game-container"]') ?? document.body;
    observer.observe(root, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [watchingPick]);

  // The anchor going away (or moving) re-checks the lookup; it may find the card's new element or fall back to the rail.
  useEffect(() => {
    if (!anchorElement || typeof ResizeObserver === 'undefined') {
      return undefined;
    }
    const observer = new ResizeObserver(() => {
      const current = shownRef.current;
      if (!current || !anchorElement.isConnected || !sameRect(current.rect, rectOf(anchorElement))) {
        bumpLayout();
      }
    });
    observer.observe(anchorElement);
    return () => observer.disconnect();
  }, [anchorElement]);

  // A Saga's card can move without being resized (a scroll, a reflow, a layout animation): the pop-out follows it.
  // Seat questions are left alone: looking theirs up again may scroll the card back into view.
  const followed = shownSeat ? null : anchorElement;
  useEffect(() => {
    if (!followed) {
      return undefined;
    }
    const check = () => {
      const current = shownRef.current;
      if (current && (!followed.isConnected || !sameRect(current.rect, rectOf(followed)))) {
        bumpLayout();
      }
    };
    window.addEventListener('scroll', check, { capture: true, passive: true });
    const timer = setInterval(check, FOLLOW_INTERVAL_MS);
    return () => {
      window.removeEventListener('scroll', check, { capture: true });
      clearInterval(timer);
    };
  }, [followed]);

  // Leaving the game closes the pop-out and gives the rail its items back.
  useEffect(() => () => {
    if (shownRef.current) {
      shownRef.current = null;
      dismiss();
    }
    store.set([]);
  }, [dismiss, store]);

  return null;
}

export default memo(RequiredDecisionPopOuts);
