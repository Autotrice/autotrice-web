import { memo, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { Crown } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { games, type Enriched } from '@autotrice/data';
import { useAppDispatch, useAppSelector } from '@app/store';

import { useLocalIdentity } from '../../../../hooks/useLocalIdentity';
import { useCommanderCommands, useSagaSacrificeCommand } from '../../GameBoardCell/useCommanderCommands';
import { useGameId } from '../../GameIdContext';
import { useGameReadOnly } from '../../GameReadOnlyContext';
import type { RadialRect } from '../radialGeometry';
import type { RadialMenuController, RadialOption, RadialStep } from '../radialMenu.types';
import {
  commanderDecisionKey,
  sagaDecisionKey,
  type RequiredDecisionStore,
} from './requiredDecisions';
import type { RadialCardRef } from './radialSources';

const NO_RETURNS: readonly Enriched.CommanderReturnOffer[] = [];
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
}

interface Shown {
  key: string;
  element: Element;
  rect: RadialRect;
}

/** How long an answered decision stays off the rail before it may come back (the command failed if it is still pending). */
const ANSWER_GRACE_MS = 3000;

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

function rectOf(element: Element): RadialRect {
  const { left, top, width, height } = element.getBoundingClientRect();
  return { left, top, width, height };
}

const sameRect = (a: RadialRect, b: RadialRect) =>
  a.left === b.left && a.top === b.top && a.width === b.width && a.height === b.height;

export interface RequiredDecisionPopOutsProps {
  store: RequiredDecisionStore;
  /** The stable half of the radial controller: this never re-renders while a menu is dragged around. */
  open: RadialMenuController<RadialCardRef>['open'];
  dismiss: RadialMenuController<RadialCardRef>['dismiss'];
  /** A gesture's pop-out is open: the question waits on the rail rather than interrupting it. */
  busy: boolean;
}

/**
 * Shows the local player's pending commander-return and Saga-sacrifice questions as required pop-outs on the card they
 * are about, one at a time. The questions are read from the game store (nothing is copied), and a question whose card
 * has no element on screen (hidden zone, collapsed pile, another view) is left to the action rail. The rail hides an
 * item only while its pop-out is showing (`store`). Renders nothing itself.
 */
function RequiredDecisionPopOuts({ store, open, dismiss, busy }: RequiredDecisionPopOutsProps) {
  const { t } = useTranslation();
  const gameId = useGameId();
  const readOnly = useGameReadOnly();
  const dispatch = useAppDispatch();
  const { localPlayerId, isSpectator } = useLocalIdentity();
  const commands = useCommanderCommands(localPlayerId);
  const sacrifice = useSagaSacrificeCommand(localPlayerId);
  const game = useAppSelector((state) => (gameId != null ? games.Selectors.getGame(state, gameId) : undefined));
  const returns = useAppSelector((state) =>
    gameId != null ? games.Selectors.getCommanderReturns(state, gameId) : NO_RETURNS,
  );
  const sagas = useAppSelector((state) =>
    gameId != null ? games.Selectors.getSagaSacrifices(state, gameId) : NO_SAGAS,
  );
  const commanderRules = game?.info.commanderRules ?? false;
  const automated = game?.info.automateCardEffects ?? false;
  const started = game?.started ?? false;
  const conceded = useAppSelector((state) =>
    gameId != null && localPlayerId != null
      ? games.Selectors.getPlayer(state, gameId, localPlayerId)?.properties.conceded ?? false
      : false,
  );

  // The same gates the rail's banners apply, so a question never shows in both places or neither.
  const decisions = useMemo<Decision[]>(() => {
    if (gameId == null || localPlayerId == null || readOnly || isSpectator) {
      return [];
    }
    const list: Decision[] = [];
    if (commanderRules && started && !conceded && commands) {
      for (const offer of returns) {
        list.push({
          key: commanderDecisionKey(offer),
          card: { playerId: localPlayerId, zone: offer.zoneName, cardId: offer.cardId },
          step: {
            caption: t('RequiredDecision.commander', { card: offer.cardName }),
            options: [
              {
                id: YES,
                chip: true,
                label: t('CommanderStatus.return', { card: offer.cardName }),
                icon: <Crown className="h-3.5 w-3.5 text-accent" aria-hidden="true" />,
              },
              { id: NO, chip: true, label: t('CommanderStatus.dismiss', { card: offer.cardName }), icon: null },
            ],
          },
          answer: (optionId) => {
            if (optionId === YES) {
              commands.returnCommander(offer);
            } else {
              dispatch(games.Actions.commanderReturnDismissed({ gameId, zoneName: offer.zoneName, cardId: offer.cardId }));
            }
          },
        });
      }
    }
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
    gameId, localPlayerId, readOnly, isSpectator, commanderRules, started, conceded, commands, returns,
    automated, sacrifice, sagas, dispatch, t,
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
  const shownRef = useRef<Shown | null>(null);
  const retriedRef = useRef('');
  const [anchorElement, setAnchorElement] = useState<Element | null>(null);
  const [showingKey, setShowingKey] = useState<string | null>(null);
  useEffect(() => {
    store.set(showingKey === null ? [...held] : [showingKey, ...held]);
  }, [store, showingKey, held]);

  useEffect(() => {
    // A menu the player opened is never interrupted: the question stays on the rail until it closes.
    if (busy && !shownRef.current) {
      return undefined;
    }
    let target: { decision: Decision; element: Element } | null = null;
    for (const decision of decisions) {
      if (answered.has(decision.key)) {
        continue;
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
    const rect = rectOf(target.element);
    if (current && current.key === target.decision.key && current.element === target.element && sameRect(current.rect, rect)) {
      return;
    }
    const { decision, element } = target;
    const opened = open(decision.card, rect, {
      initial: decision.step,
      required: true,
      takeFocus: false,
      onPick: (option: RadialOption) => {
        shownRef.current = null;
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
    shownRef.current = opened ? { key: decision.key, element, rect } : null;
    setShowingKey(opened ? decision.key : null);
    setAnchorElement(opened ? element : null);
  }, [decisions, answered, layoutVersion, open, dismiss, busy]);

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
