import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { MotionConfig } from 'motion/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { games } from '@autotrice/data';

import { createMockWebClient } from '../../../../../../__test-utils__';
import { renderWithProviders, testI18n } from '../../../../../../__test-utils__/renderWithProviders';
import { buildSeatGameState } from '../../../../__test-utils__/seatFixtures';
import SagaSacrificeBanner from '../../../TurnBar/SagaSacrificeBanner';
import sagaText from '../../../TurnBar/SagaSacrificeBanner.i18n.json';
import requiredText from './RequiredDecisionPopOuts.i18n.json';
import { GameIdProvider } from '../../GameIdContext';
import { ESCAPE_SELECTION, registerEscape } from '../../../../hooks/escapeStack';
import { RadialGestureProvider } from './RadialGestureContext';
import type { RadialGestures } from './useRadialGestures';
import { useRegisterSeatDecisions, type SeatDecision } from './seatDecisions';

const SAGA = { cardId: 9, cardName: 'The Bath Song', chapters: 3 };

const added: HTMLElement[] = [];

/** A card element on screen, found by the same data attributes the gesture layer reads. */
function addCard(zone: string, cardId: number, owner = 1) {
  const el = document.createElement('div');
  el.setAttribute('data-card-id', String(cardId));
  el.setAttribute('data-card-owner', String(owner));
  el.setAttribute('data-card-zone', zone);
  el.getBoundingClientRect = () => ({
    left: 300, top: 300, width: 100, height: 140, right: 400, bottom: 440, x: 300, y: 300, toJSON: () => ({}),
  });
  document.body.appendChild(el);
  added.push(el);
  return el;
}

/** A copy of a card that is on the page but not laid out (zero size), as a hidden duplicate would be. */
function addHiddenCopy(zone: string, cardId: number) {
  const el = document.createElement('div');
  el.setAttribute('data-card-id', String(cardId));
  el.setAttribute('data-card-owner', '1');
  el.setAttribute('data-card-zone', zone);
  document.body.appendChild(el);
  added.push(el);
  return el;
}

function removeCard(el: HTMLElement) {
  act(() => {
    el.remove();
    window.dispatchEvent(new Event('resize'));
  });
}

interface Options {
  sagaSacrifices?: typeof SAGA[];
}

function setup({ sagaSacrifices = [] }: Options = {}) {
  const preloadedState = buildSeatGameState({
    localPlayerId: 1,
    seats: [{ playerId: 1, name: 'Alice' }, { playerId: 2, name: 'Bob' }],
    automateCardEffects: true,
  });
  const game = preloadedState.games.games[1];
  game.sagaSacrifices = sagaSacrifices;
  const webClient = createMockWebClient();
  const bridge = { current: null as RadialGestures | null };
  const utils = renderWithProviders(
    <MotionConfig reducedMotion="always">
      <GameIdProvider value={1}>
        <RadialGestureProvider enabled blocked={false} bridge={bridge}>
          <SagaSacrificeBanner inline />
        </RadialGestureProvider>
      </GameIdProvider>
    </MotionConfig>,
    { preloadedState, webClient },
  );
  return { ...utils, game: webClient.request.game, bridge };
}

const chip = (name: RegExp) => screen.getByRole('menuitem', { name });

describe('required decision pop-outs', () => {
  let resizeCallbacks: Array<() => void>;

  beforeEach(() => {
    // The shared test i18n does not carry these keys.
    testI18n.addResourceBundle('en-US', 'translation', { ...sagaText, ...requiredText }, true, true);
    resizeCallbacks = [];
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback: (entries: unknown[]) => void) {
        resizeCallbacks.push(() => callback([]));
      }
      observe() {}
      disconnect() {}
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    while (added.length > 0) {
      added.pop()?.remove();
    }
  });

  describe('opened programmatically', () => {
    it('shows the question as the caption, the answers as chips, with no Back button', () => {
      addCard('table', 9);
      setup({ sagaSacrifices: [SAGA] });
      expect(screen.getByTestId('radial-menu-step-caption')).toHaveTextContent('Sacrifice The Bath Song?');
      expect(screen.getAllByRole('menuitem').map((item) => item.getAttribute('data-chip'))).toEqual(['true', 'true']);
      expect(screen.queryByTestId('radial-menu-back')).not.toBeInTheDocument();
      expect(screen.getByTestId('radial-menu-dim')).toBeInTheDocument();
    });

    it('does not dim the board, or take clicks outside its chips, until it is used', () => {
      addCard('table', 9);
      setup({ sagaSacrifices: [SAGA] });
      const dim = screen.getByTestId('radial-menu-dim');
      expect(dim).toHaveAttribute('data-dimming', 'false');
      expect(dim).toHaveClass('ring-accent');
      expect(dim.style.boxShadow).toBe('');
      expect(screen.getByRole('menu')).toHaveClass('pointer-events-none');
      // Board clicks still reach the board.
      const onBoard = vi.fn();
      document.body.addEventListener('click', onBoard);
      fireEvent.click(document.body);
      document.body.removeEventListener('click', onBoard);
      expect(onBoard).toHaveBeenCalled();
    });

    it('dims while a chip is hovered and stops when the pointer leaves it', () => {
      addCard('table', 9);
      setup({ sagaSacrifices: [SAGA] });
      const first = screen.getAllByRole('menuitem')[0];
      fireEvent.pointerEnter(first);
      expect(screen.getByTestId('radial-menu-dim')).toHaveAttribute('data-dimming', 'true');
      expect(screen.getByTestId('radial-menu-dim').style.boxShadow).not.toBe('');
      fireEvent.pointerLeave(first);
      expect(screen.getByTestId('radial-menu-dim')).toHaveAttribute('data-dimming', 'false');
    });

    it('dims while the keyboard has a chip highlighted', () => {
      addCard('table', 9);
      setup({ sagaSacrifices: [SAGA] });
      fireEvent.keyDown(screen.getByRole('menu'), { key: 'ArrowDown' });
      expect(screen.getByTestId('radial-menu-dim')).toHaveAttribute('data-dimming', 'true');
    });

    it('finds a card element that mounts on the next frame, and keeps the rail item until then', async () => {
      setup({ sagaSacrifices: [SAGA] });
      expect(screen.getByTestId('saga-sacrifice')).toBeInTheDocument();
      addCard('table', 9);
      await waitFor(() => expect(screen.getByRole('menu')).toBeInTheDocument());
      expect(screen.queryByTestId('saga-sacrifice')).not.toBeInTheDocument();
    });

    it('retries the lookup only once per pending set', async () => {
      const raf = vi.spyOn(window, 'requestAnimationFrame');
      setup({ sagaSacrifices: [SAGA] });
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 80));
      });
      expect(raf).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId('saga-sacrifice')).toBeInTheDocument();
    });

    it('ignores Escape, an outside press and the window losing focus', () => {
      addCard('table', 9);
      setup({ sagaSacrifices: [SAGA] });
      fireEvent.keyDown(document.body, { key: 'Escape' });
      fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
      fireEvent.pointerDown(document.body);
      fireEvent.click(document.body);
      act(() => {
        window.dispatchEvent(new Event('blur'));
      });
      expect(screen.getByRole('menu')).toBeInTheDocument();
      expect(screen.queryByTestId('saga-sacrifice')).not.toBeInTheDocument();
    });

    it('lets Escape reach the layers below it', () => {
      addCard('table', 9);
      setup({ sagaSacrifices: [SAGA] });
      const lower = vi.fn(() => true);
      const unregister = registerEscape(ESCAPE_SELECTION, lower);
      fireEvent.keyDown(document.body, { key: 'Escape' });
      fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
      unregister();
      expect(lower).toHaveBeenCalledTimes(2);
      expect(screen.getByRole('menu')).toBeInTheDocument();
    });

    /** A land with two colours, so a click on it has something to ask. */
    function registerLand(bridge: { current: RadialGestures | null }, cardId: number) {
      act(() => {
        bridge.current!.registry.register({
          options: (card) => (card.cardId === cardId ? [{ id: 'W', label: 'W', icon: null }, { id: 'U', label: 'U', icon: null }] : null),
          onCommit: vi.fn(),
        });
      });
    }

    it('gives way to the pop-out of another card, waits on the rail, then comes back', async () => {
      addCard('table', 9);
      const land = addCard('table', 3);
      const { bridge } = setup({ sagaSacrifices: [SAGA] });
      registerLand(bridge, 3);
      let claimed = false;
      act(() => {
        claimed = bridge.current!.claimCardClick({ target: land, clientX: 350, clientY: 350 });
      });
      expect(claimed).toBe(true);
      expect(screen.getByRole('menuitem', { name: 'W' })).toBeInTheDocument();
      await waitFor(() => expect(screen.queryByTestId('radial-menu-step-caption')).not.toBeInTheDocument());
      expect(screen.getByTestId('saga-sacrifice')).toBeInTheDocument();

      act(() => {
        bridge.current!.controller.cancel();
      });
      await waitFor(() => expect(screen.getByTestId('radial-menu-step-caption')).toHaveTextContent('The Bath Song'));
      await waitFor(() => expect(screen.queryByTestId('saga-sacrifice')).not.toBeInTheDocument());
    });

    it('leaves a click on a card with nothing to ask to the board', () => {
      addCard('table', 9);
      const creature = addCard('table', 4);
      const { bridge } = setup({ sagaSacrifices: [SAGA] });
      let claimed = true;
      act(() => {
        claimed = bridge.current!.claimCardClick({ target: creature, clientX: 350, clientY: 350 });
      });
      expect(claimed).toBe(false);
      expect(screen.getByTestId('radial-menu-step-caption')).toHaveTextContent('The Bath Song');
    });
  });

  describe('while a gesture pop-out is open', () => {
    it('waits on the rail without cancelling it, then opens once it closes', async () => {
      const { bridge } = setup({ sagaSacrifices: [SAGA] });
      // The player's own menu is open first; the Saga is not on screen yet.
      addCard('table', 3);
      act(() => {
        bridge.current!.controller.open({ playerId: 1, zone: 'table', cardId: 3 }, { left: 0, top: 0, width: 50, height: 50 }, {
          initial: { options: [{ id: 'x', label: 'Mine', icon: null }] },
        });
      });
      addCard('table', 9);
      act(() => {
        window.dispatchEvent(new Event('resize'));
      });
      expect(screen.getAllByRole('menu')).toHaveLength(1);
      expect(screen.getByRole('menuitem', { name: 'Mine' })).toBeInTheDocument();
      expect(screen.getByTestId('saga-sacrifice')).toBeInTheDocument();
      act(() => bridge.current!.controller.cancel());
      await waitFor(() => expect(screen.getByTestId('radial-menu-step-caption')).toHaveTextContent('The Bath Song'));
      expect(screen.queryByTestId('saga-sacrifice')).not.toBeInTheDocument();
    });
  });

  describe('which element is the anchor', () => {
    it('skips a copy of the card that has no size', () => {
      addHiddenCopy('table', 9);
      addCard('table', 9);
      setup({ sagaSacrifices: [SAGA] });
      expect(screen.getByTestId('radial-menu-dim').style.left).toBe('298px');
    });

    it('does not open on a card that exists only as a hidden copy', () => {
      addHiddenCopy('table', 9);
      setup({ sagaSacrifices: [SAGA] });
      expect(screen.queryByRole('menu')).not.toBeInTheDocument();
      expect(screen.getByTestId('saga-sacrifice')).toBeInTheDocument();
    });
  });

  describe('saga sacrifice', () => {
    it('opens on the saga and sends the rail command', async () => {
      addCard('table', 9);
      const { game } = setup({ sagaSacrifices: [SAGA] });
      expect(screen.getByTestId('radial-menu-step-caption')).toHaveTextContent('Sacrifice The Bath Song?');
      expect(screen.queryByTestId('saga-sacrifice')).not.toBeInTheDocument();
      fireEvent.click(chip(/Sacrifice The Bath Song \(final chapter done\)/));
      expect(game.moveCard).toHaveBeenCalledWith(1, expect.objectContaining({
        startPlayerId: 1, startZone: 'table', targetZone: 'grave', cardsToMove: { card: [{ cardId: 9 }] },
      }));
      await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());
    });

    it('dismisses from the second chip', async () => {
      addCard('table', 9);
      const { game, store } = setup({ sagaSacrifices: [SAGA] });
      fireEvent.click(chip(/Dismiss The Bath Song/));
      expect(game.moveCard).not.toHaveBeenCalled();
      expect(store.getState().games.games[1].sagaSacrifices).toEqual([]);
    });

    it('keeps the rail item when the saga has no element, and falls back when it goes', async () => {
      setup({ sagaSacrifices: [SAGA] });
      expect(screen.getByTestId('saga-sacrifice')).toBeInTheDocument();
    });

    it('falls back to the rail item when the saga element disappears', async () => {
      const card = addCard('table', 9);
      setup({ sagaSacrifices: [SAGA] });
      expect(screen.queryByTestId('saga-sacrifice')).not.toBeInTheDocument();
      removeCard(card);
      await waitFor(() => expect(screen.getByTestId('saga-sacrifice')).toBeInTheDocument());
      expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    });

    it('closes when the offer is resolved elsewhere', async () => {
      addCard('table', 9);
      const { store } = setup({ sagaSacrifices: [SAGA] });
      act(() => {
        store.dispatch(games.Actions.sagaSacrificeDismissed({ gameId: 1, cardId: 9 }));
      });
      await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());
    });
  });

  describe('when the board moves under it', () => {
    const moveTo = (el: HTMLElement, left: number) => {
      el.getBoundingClientRect = () => ({
        left, top: 300, width: 100, height: 140, right: left + 100, bottom: 440, x: left, y: 300, toJSON: () => ({}),
      });
    };
    const ringLeft = () => screen.getByTestId('radial-menu-dim').style.left;

    it('follows the Saga when a container scrolls', async () => {
      // The periodic check never fires here: the scroll itself moves the pop-out.
      vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
      try {
        const card = addCard('table', 9);
        setup({ sagaSacrifices: [SAGA] });
        expect(ringLeft()).toBe('298px');
        moveTo(card, 500);
        act(() => {
          fireEvent.scroll(document.body);
        });
        await waitFor(() => expect(ringLeft()).toBe('498px'));
      } finally {
        vi.useRealTimers();
      }
    });

    it('follows the Saga when a reflow moves it without resizing it', async () => {
      const card = addCard('table', 9);
      setup({ sagaSacrifices: [SAGA] });
      moveTo(card, 500);
      await waitFor(() => expect(ringLeft()).toBe('498px'));
    });
  });

  describe('several decisions', () => {
    it('does not ask again for a decision answered but not yet gone from the store', async () => {
      addCard('table', 9);
      const { game } = setup({ sagaSacrifices: [SAGA] });
      fireEvent.click(chip(/Sacrifice The Bath Song \(final chapter done\)/));
      expect(game.moveCard).toHaveBeenCalledTimes(1);
      await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());
      // Still pending in the store (the server has not answered): neither surface offers it again straight away.
      expect(screen.queryByTestId('saga-sacrifice')).not.toBeInTheDocument();
      expect(screen.queryByRole('menu')).not.toBeInTheDocument();
      expect(game.moveCard).toHaveBeenCalledTimes(1);
    });

    it('brings the rail item back only if the offer is still pending after 3 seconds', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      try {
        addCard('table', 9);
        const { game } = setup({ sagaSacrifices: [SAGA] });
        fireEvent.click(chip(/Sacrifice The Bath Song \(final chapter done\)/));
        act(() => {
          vi.advanceTimersByTime(2900);
        });
        expect(screen.queryByTestId('saga-sacrifice')).not.toBeInTheDocument();
        act(() => {
          vi.advanceTimersByTime(200);
        });
        expect(screen.getByTestId('saga-sacrifice')).toBeInTheDocument();
        expect(game.moveCard).toHaveBeenCalledTimes(1);
      } finally {
        vi.useRealTimers();
      }
    });

    it('hides an answered Saga from both surfaces too, and sends one command', () => {
      addCard('table', 9);
      const { game } = setup({ sagaSacrifices: [SAGA] });
      fireEvent.click(chip(/Sacrifice The Bath Song \(final chapter done\)/));
      expect(screen.queryByTestId('saga-sacrifice')).not.toBeInTheDocument();
      expect(game.moveCard).toHaveBeenCalledTimes(1);
    });
  });
});


describe('board pick keyboard and contextmenu', () => {
  let resizeCallbacks: Array<() => void>;

  beforeEach(() => {
    testI18n.addResourceBundle('en-US', 'translation', { ...sagaText, ...requiredText }, true, true);
    resizeCallbacks = [];
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback: (entries: unknown[]) => void) {
        resizeCallbacks.push(() => callback([]));
      }
      observe() {}
      disconnect() {}
    });
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    while (added.length > 0) {
      added.pop()?.remove();
    }
  });

  /** Renders the provider tree with a child that registers a SeatDecision. */
  function setupBoardPick(decision: SeatDecision) {
    const preloadedState = buildSeatGameState({
      localPlayerId: 1,
      seats: [{ playerId: 1, name: 'Alice' }, { playerId: 2, name: 'Bob' }],
      automateCardEffects: true,
    });
    const webClient = createMockWebClient();
    const bridge = { current: null as RadialGestures | null };

    function DecisionRegistrar() {
      useRegisterSeatDecisions([decision], true);
      return null;
    }

    renderWithProviders(
      <MotionConfig reducedMotion="always">
        <GameIdProvider value={1}>
          <RadialGestureProvider enabled blocked={false} bridge={bridge}>
            <DecisionRegistrar />
          </RadialGestureProvider>
        </GameIdProvider>
      </MotionConfig>,
      { preloadedState, webClient },
    );
    return bridge;
  }

  it('a seat question, unlike a Saga one, is not replaced by the pop-out of another card', () => {
    addCard('table', 9);
    const bridge = setupBoardPick({
      key: 'seat:9',
      card: { playerId: 1, zone: 'table', cardId: 9 },
      step: { caption: 'Pick a colour', options: [{ id: 'W', label: 'W', icon: null }] },
      answer: vi.fn(),
      boardPlayerId: 1,
    });
    let opened = true;
    act(() => {
      opened = bridge.current!.controller.open({ playerId: 1, zone: 'table', cardId: 3 }, { left: 0, top: 0, width: 50, height: 50 }, {
        initial: { options: [{ id: 'x', label: 'Other', icon: null }] },
      });
    });
    expect(opened).toBe(false);
    expect(screen.getByTestId('radial-menu-step-caption')).toHaveTextContent('Pick a colour');
  });

  /** Build a SeatDecision with boardPick for card `cardId` on the local player's table. */
  function makeBoardPickDecision(
    cardId: number,
    optionId = 'pick-1',
    answerFn?: (optionId: string) => void,
  ): SeatDecision {
    return {
      key: `bp-${cardId}`,
      card: { playerId: 1, zone: 'table', cardId },
      step: {
        caption: 'Pick a card',
        options: [
          { id: optionId, label: 'Pick', icon: null },
          { id: 'skip', label: 'Skip', chip: true, icon: null },
        ],
      },
      answer: answerFn ?? (() => {}),
      boardPlayerId: 1,
      boardPick: {
        owner: 1,
        items: [{ optionId, cardId }],
      },
    };
  }

  it('Enter on a focused outlined card calls answer, prevents default, and stops propagation', () => {
    const answer = vi.fn();
    const decision = makeBoardPickDecision(42, 'opt-a', answer);
    const card = addCard('table', 42);
    setupBoardPick(decision);

    // Track whether a card-level keydown listener fires (it should NOT — propagation stopped)
    let cardListenerFired = false;
    card.addEventListener('keydown', () => {
      cardListenerFired = true;
    });

    const event = new KeyboardEvent('keydown', {
      key: 'Enter', bubbles: true, cancelable: true,
    });
    // Dispatch on the card element so eligibleAt(e) finds it via e.target.closest('[data-card-id]')
    act(() => {
      card.dispatchEvent(event);
    });

    expect(answer).toHaveBeenCalledWith('opt-a');
    expect(event.defaultPrevented).toBe(true);
    expect(cardListenerFired).toBe(false);
  });

  it('Space on a focused outlined card calls answer and stops propagation', () => {
    const answer = vi.fn();
    const decision = makeBoardPickDecision(43, 'opt-b', answer);
    const card = addCard('table', 43);
    setupBoardPick(decision);

    let cardListenerFired = false;
    card.addEventListener('keydown', () => {
      cardListenerFired = true;
    });

    const event = new KeyboardEvent('keydown', {
      key: ' ', bubbles: true, cancelable: true,
    });
    act(() => {
      card.dispatchEvent(event);
    });

    expect(answer).toHaveBeenCalledWith('opt-b');
    expect(event.defaultPrevented).toBe(true);
    expect(cardListenerFired).toBe(false);
  });

  it('right-clicking (contextmenu) on an outlined card prevents default and stops propagation', () => {
    const decision = makeBoardPickDecision(44, 'opt-c');
    const card = addCard('table', 44);
    setupBoardPick(decision);

    let cardListenerFired = false;
    card.addEventListener('contextmenu', () => {
      cardListenerFired = true;
    });

    const event = new MouseEvent('contextmenu', {
      bubbles: true, cancelable: true,
    });
    act(() => {
      card.dispatchEvent(event);
    });

    expect(event.defaultPrevented).toBe(true);
    expect(cardListenerFired).toBe(false);
  });

  it('Shift+Enter (modified key) does NOT call answer', () => {
    const answer = vi.fn();
    const decision = makeBoardPickDecision(45, 'opt-d', answer);
    const card = addCard('table', 45);
    setupBoardPick(decision);

    const event = new KeyboardEvent('keydown', {
      key: 'Enter', bubbles: true, cancelable: true, shiftKey: true,
    });
    act(() => {
      card.dispatchEvent(event);
    });

    expect(answer).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
  });

  it('ContextMenu key on an outlined card prevents default and stops propagation', () => {
    const decision = makeBoardPickDecision(46, 'opt-e');
    const card = addCard('table', 46);
    setupBoardPick(decision);

    let cardListenerFired = false;
    card.addEventListener('keydown', () => {
      cardListenerFired = true;
    });

    const event = new KeyboardEvent('keydown', {
      key: 'ContextMenu', bubbles: true, cancelable: true,
    });
    act(() => {
      card.dispatchEvent(event);
    });

    expect(event.defaultPrevented).toBe(true);
    expect(cardListenerFired).toBe(false);
  });

  it('Shift+F10 on an outlined card prevents default and stops propagation', () => {
    const decision = makeBoardPickDecision(47, 'opt-f');
    const card = addCard('table', 47);
    setupBoardPick(decision);

    let cardListenerFired = false;
    card.addEventListener('keydown', () => {
      cardListenerFired = true;
    });

    const event = new KeyboardEvent('keydown', {
      key: 'F10', bubbles: true, cancelable: true, shiftKey: true,
    });
    act(() => {
      card.dispatchEvent(event);
    });

    expect(event.defaultPrevented).toBe(true);
    expect(cardListenerFired).toBe(false);
  });

  it('Enter on a NON-outlined card is NOT swallowed', () => {
    const answer = vi.fn();
    // Decision for cardId 48, but we dispatch on cardId 99 (not in boardPick.items)
    const decision = makeBoardPickDecision(48, 'opt-g', answer);
    const otherCard = addCard('table', 99);
    setupBoardPick(decision);

    let cardListenerFired = false;
    otherCard.addEventListener('keydown', () => {
      cardListenerFired = true;
    });

    const event = new KeyboardEvent('keydown', {
      key: 'Enter', bubbles: true, cancelable: true,
    });
    act(() => {
      otherCard.dispatchEvent(event);
    });

    expect(answer).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
    expect(cardListenerFired).toBe(true);
  });

  it('contextmenu on a NON-outlined card is NOT swallowed', () => {
    const decision = makeBoardPickDecision(50, 'opt-h');
    const otherCard = addCard('table', 100);
    setupBoardPick(decision);

    let cardListenerFired = false;
    otherCard.addEventListener('contextmenu', () => {
      cardListenerFired = true;
    });

    const event = new MouseEvent('contextmenu', {
      bubbles: true, cancelable: true,
    });
    act(() => {
      otherCard.dispatchEvent(event);
    });

    expect(event.defaultPrevented).toBe(false);
    expect(cardListenerFired).toBe(true);
  });

  it('scopes the board-pick observer to game-container, skips unrelated mutations, and cleans up', async () => {
    const container = document.createElement('div');
    container.setAttribute('data-testid', 'game-container');
    document.body.appendChild(container);
    added.push(container);

    const card = document.createElement('div');
    card.setAttribute('data-card-id', '60');
    card.setAttribute('data-card-owner', '1');
    card.setAttribute('data-card-zone', 'table');
    card.getBoundingClientRect = () => ({
      left: 300, top: 300, width: 100, height: 140, right: 400, bottom: 440, x: 300, y: 300, toJSON: () => ({}),
    });
    container.appendChild(card);

    const observeSpy = vi.spyOn(MutationObserver.prototype, 'observe');
    const disconnectSpy = vi.spyOn(MutationObserver.prototype, 'disconnect');
    const rafSpy = vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(91);
    const cancelSpy = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});

    try {
      setupBoardPick(makeBoardPickDecision(60, 'opt-scope'));
      expect(observeSpy).toHaveBeenCalledWith(container, { childList: true, subtree: true });

      const noise = document.createElement('span');
      noise.textContent = 'chat line';
      container.appendChild(noise);
      await Promise.resolve();
      expect(rafSpy).not.toHaveBeenCalled();

      const otherCard = document.createElement('div');
      otherCard.setAttribute('data-card-id', '61');
      container.appendChild(otherCard);
      await Promise.resolve();
      expect(rafSpy).toHaveBeenCalledTimes(1);

      cleanup();
      expect(disconnectSpy).toHaveBeenCalled();
      expect(cancelSpy).toHaveBeenCalledWith(91);
    } finally {
      observeSpy.mockRestore();
      disconnectSpy.mockRestore();
      rafSpy.mockRestore();
      cancelSpy.mockRestore();
    }
  });
});
