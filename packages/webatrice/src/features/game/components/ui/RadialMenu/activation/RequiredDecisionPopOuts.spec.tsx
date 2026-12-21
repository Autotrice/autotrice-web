import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { MotionConfig } from 'motion/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { games } from '@autotrice/data';

import { createMockWebClient } from '../../../../../../__test-utils__';
import { renderWithProviders, testI18n } from '../../../../../../__test-utils__/renderWithProviders';
import { buildSeatGameState } from '../../../../__test-utils__/seatFixtures';
import CommanderReturnBanner from '../../../TurnBar/CommanderReturnBanner';
import SagaSacrificeBanner from '../../../TurnBar/SagaSacrificeBanner';
import sagaText from '../../../TurnBar/SagaSacrificeBanner.i18n.json';
import requiredText from './RequiredDecisionPopOuts.i18n.json';
import { GameIdProvider } from '../../GameIdContext';
import { RadialGestureProvider } from './RadialGestureContext';
import type { RadialGestures } from './useRadialGestures';

const COMMANDER = { zoneName: 'grave', cardId: 7, position: 0, cardName: 'Atraxa' };
const SECOND_COMMANDER = { zoneName: 'exile', cardId: 8, position: 0, cardName: 'Tymna' };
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
  commanderReturns?: typeof COMMANDER[];
  sagaSacrifices?: typeof SAGA[];
}

function setup({ commanderReturns = [], sagaSacrifices = [] }: Options = {}) {
  const preloadedState = buildSeatGameState({
    localPlayerId: 1,
    seats: [{ playerId: 1, name: 'Alice' }, { playerId: 2, name: 'Bob' }],
    automateCardEffects: true,
  });
  const game = preloadedState.games.games[1];
  game.info.commanderRules = true;
  game.commanderReturns = commanderReturns;
  game.sagaSacrifices = sagaSacrifices;
  const webClient = createMockWebClient();
  const bridge = { current: null as RadialGestures | null };
  const utils = renderWithProviders(
    <MotionConfig reducedMotion="always">
      <GameIdProvider value={1}>
        <RadialGestureProvider enabled blocked={false} bridge={bridge}>
          <CommanderReturnBanner inline />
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
      addCard('grave', 7);
      setup({ commanderReturns: [COMMANDER] });
      expect(screen.getByTestId('radial-menu-step-caption')).toHaveTextContent('Return Atraxa to the command zone?');
      expect(screen.getAllByRole('menuitem').map((item) => item.getAttribute('data-chip'))).toEqual(['true', 'true']);
      expect(screen.queryByTestId('radial-menu-back')).not.toBeInTheDocument();
      expect(screen.getByTestId('radial-menu-dim')).toBeInTheDocument();
    });

    it('does not dim the board, or take clicks outside its chips, until it is used', () => {
      addCard('grave', 7);
      setup({ commanderReturns: [COMMANDER] });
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
      addCard('grave', 7);
      setup({ commanderReturns: [COMMANDER] });
      const first = screen.getAllByRole('menuitem')[0];
      fireEvent.pointerEnter(first);
      expect(screen.getByTestId('radial-menu-dim')).toHaveAttribute('data-dimming', 'true');
      expect(screen.getByTestId('radial-menu-dim').style.boxShadow).not.toBe('');
      fireEvent.pointerLeave(first);
      expect(screen.getByTestId('radial-menu-dim')).toHaveAttribute('data-dimming', 'false');
    });

    it('dims while the keyboard has a chip highlighted', () => {
      addCard('grave', 7);
      setup({ commanderReturns: [COMMANDER] });
      fireEvent.keyDown(screen.getByRole('menu'), { key: 'ArrowDown' });
      expect(screen.getByTestId('radial-menu-dim')).toHaveAttribute('data-dimming', 'true');
    });

    it('finds a card element that mounts on the next frame, and keeps the rail item until then', async () => {
      setup({ commanderReturns: [COMMANDER] });
      expect(screen.getByTestId('commander-return')).toBeInTheDocument();
      addCard('grave', 7);
      await waitFor(() => expect(screen.getByRole('menu')).toBeInTheDocument());
      expect(screen.queryByTestId('commander-return')).not.toBeInTheDocument();
    });

    it('retries the lookup only once per pending set', async () => {
      const raf = vi.spyOn(window, 'requestAnimationFrame');
      setup({ commanderReturns: [COMMANDER] });
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 80));
      });
      expect(raf).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId('commander-return')).toBeInTheDocument();
    });

    it('ignores Escape, an outside press and the window losing focus', () => {
      addCard('grave', 7);
      setup({ commanderReturns: [COMMANDER] });
      fireEvent.keyDown(document.body, { key: 'Escape' });
      fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
      fireEvent.pointerDown(document.body);
      fireEvent.click(document.body);
      act(() => {
        window.dispatchEvent(new Event('blur'));
      });
      expect(screen.getByRole('menu')).toBeInTheDocument();
      expect(screen.queryByTestId('commander-return')).not.toBeInTheDocument();
    });

    it('is not replaced or closed by a gesture on another card', () => {
      addCard('grave', 7);
      const { bridge } = setup({ commanderReturns: [COMMANDER] });
      let opened = true;
      act(() => {
        opened = bridge.current!.controller.open({ playerId: 1, zone: 'table', cardId: 3 }, { left: 0, top: 0, width: 50, height: 50 }, {
          initial: { options: [{ id: 'x', label: 'Other', icon: null }] },
        });
        bridge.current!.controller.cancel();
      });
      expect(opened).toBe(false);
      expect(screen.getAllByRole('menu')).toHaveLength(1);
      expect(screen.getByTestId('radial-menu-step-caption')).toHaveTextContent('Atraxa');
    });
  });

  describe('commander return', () => {
    it('opens on the card and hides the rail item, then sends the rail command', async () => {
      addCard('grave', 7);
      const { game } = setup({ commanderReturns: [COMMANDER] });
      expect(screen.queryByTestId('commander-return')).not.toBeInTheDocument();
      fireEvent.click(chip(/Return Atraxa to command zone/));
      expect(game.moveCard).toHaveBeenCalledWith(1, expect.objectContaining({
        startPlayerId: 1,
        startZone: 'grave',
        cardsToMove: { card: [{ cardId: 7 }] },
        targetPlayerId: 1,
        targetZone: 'command',
      }));
      await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());
    });

    it('dismisses the offer from the second chip, as the rail does', async () => {
      addCard('grave', 7);
      const { game, store } = setup({ commanderReturns: [COMMANDER] });
      fireEvent.click(chip(/Leave Atraxa where it is/));
      expect(game.moveCard).not.toHaveBeenCalled();
      expect(store.getState().games.games[1].commanderReturns).toEqual([]);
      await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());
    });

    it('keeps the rail item when the card has no element on screen', () => {
      setup({ commanderReturns: [COMMANDER] });
      expect(screen.queryByRole('menu')).not.toBeInTheDocument();
      expect(screen.getByTestId('commander-return')).toBeInTheDocument();
    });

    it('falls back to the rail item when the anchor disappears', async () => {
      const card = addCard('grave', 7);
      setup({ commanderReturns: [COMMANDER] });
      expect(screen.getByRole('menu')).toBeInTheDocument();
      removeCard(card);
      await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());
      expect(screen.getByTestId('commander-return')).toBeInTheDocument();
    });

    it('re-checks the anchor when the observed card element goes away', async () => {
      const card = addCard('grave', 7);
      setup({ commanderReturns: [COMMANDER] });
      act(() => {
        card.remove();
        resizeCallbacks.forEach((callback) => callback());
      });
      await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());
      expect(screen.getByTestId('commander-return')).toBeInTheDocument();
    });

    it('closes when the decision is resolved elsewhere, and the rail stays empty', async () => {
      addCard('grave', 7);
      const { store } = setup({ commanderReturns: [COMMANDER] });
      expect(screen.getByRole('menu')).toBeInTheDocument();
      act(() => {
        store.dispatch(games.Actions.commanderReturnDismissed({ gameId: 1, zoneName: 'grave', cardId: 7 }));
      });
      await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());
      expect(screen.queryByTestId('commander-return')).not.toBeInTheDocument();
    });
  });

  describe('while a gesture pop-out is open', () => {
    it('waits on the rail without cancelling it, then opens once it closes', async () => {
      const { bridge } = setup({ commanderReturns: [COMMANDER] });
      // The player's own menu is open first; the commander's card is not on screen yet.
      addCard('table', 3);
      act(() => {
        bridge.current!.controller.open({ playerId: 1, zone: 'table', cardId: 3 }, { left: 0, top: 0, width: 50, height: 50 }, {
          initial: { options: [{ id: 'x', label: 'Mine', icon: null }] },
        });
      });
      addCard('grave', 7);
      act(() => {
        window.dispatchEvent(new Event('resize'));
      });
      expect(screen.getAllByRole('menu')).toHaveLength(1);
      expect(screen.getByRole('menuitem', { name: 'Mine' })).toBeInTheDocument();
      expect(screen.getByTestId('commander-return')).toBeInTheDocument();
      act(() => bridge.current!.controller.cancel());
      await waitFor(() => expect(screen.getByTestId('radial-menu-step-caption')).toHaveTextContent('Atraxa'));
      expect(screen.queryByTestId('commander-return')).not.toBeInTheDocument();
    });
  });

  describe('which element is the anchor', () => {
    it('skips a copy of the card that has no size', () => {
      addHiddenCopy('grave', 7);
      addCard('grave', 7);
      setup({ commanderReturns: [COMMANDER] });
      expect(screen.getByTestId('radial-menu-dim').style.left).toBe('298px');
    });

    it('does not open on a card that exists only as a hidden copy', () => {
      addHiddenCopy('grave', 7);
      setup({ commanderReturns: [COMMANDER] });
      expect(screen.queryByRole('menu')).not.toBeInTheDocument();
      expect(screen.getByTestId('commander-return')).toBeInTheDocument();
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

  describe('several decisions', () => {
    it('shows them one at a time in the rail order, the rest staying on the rail', async () => {
      addCard('grave', 7);
      addCard('exile', 8);
      addCard('table', 9);
      setup({ commanderReturns: [COMMANDER, SECOND_COMMANDER], sagaSacrifices: [SAGA] });
      expect(screen.getAllByRole('menu')).toHaveLength(1);
      expect(screen.getByTestId('radial-menu-step-caption')).toHaveTextContent('Atraxa');
      // The rail lists the ones not asked yet.
      expect(screen.getAllByTestId('commander-return')).toHaveLength(1);
      expect(screen.getByTestId('saga-sacrifice')).toBeInTheDocument();

      fireEvent.click(chip(/Leave Atraxa where it is/));
      await waitFor(() => expect(screen.getByTestId('radial-menu-step-caption')).toHaveTextContent('Tymna'));
      fireEvent.click(chip(/Leave Tymna where it is/));
      await waitFor(() => expect(screen.getByTestId('radial-menu-step-caption')).toHaveTextContent('The Bath Song'));
      expect(screen.queryByTestId('saga-sacrifice')).not.toBeInTheDocument();
    });

    it('does not ask again for a decision answered but not yet gone from the store', async () => {
      addCard('grave', 7);
      const { game } = setup({ commanderReturns: [COMMANDER] });
      fireEvent.click(chip(/Return Atraxa to command zone/));
      expect(game.moveCard).toHaveBeenCalledTimes(1);
      await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());
      // Still pending in the store (the server has not answered): neither surface offers it again straight away.
      expect(screen.queryByTestId('commander-return')).not.toBeInTheDocument();
      expect(screen.queryByRole('menu')).not.toBeInTheDocument();
      expect(game.moveCard).toHaveBeenCalledTimes(1);
    });

    it('brings the rail item back only if the offer is still pending after 3 seconds', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      try {
        addCard('grave', 7);
        const { game } = setup({ commanderReturns: [COMMANDER] });
        fireEvent.click(chip(/Return Atraxa to command zone/));
        act(() => {
          vi.advanceTimersByTime(2900);
        });
        expect(screen.queryByTestId('commander-return')).not.toBeInTheDocument();
        act(() => {
          vi.advanceTimersByTime(200);
        });
        expect(screen.getByTestId('commander-return')).toBeInTheDocument();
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
