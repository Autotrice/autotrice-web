// The mana and tap-ability questions, asked in the card pop-out through the real pop-out layer: answering by click and
// key, Skip and Skip all, never skipped by Escape, anchoring when the card is not on screen, and the hand size pop-up
// due at the same time. The question is a required pop-out on the card, with no minimise chip of its own.

import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { MotionConfig } from 'motion/react';

import { getBoardPick } from '../../../hooks/boardPickStore';
import { createMockWebClient } from '../../../../../__test-utils__';
import { renderWithProviders, testI18n } from '../../../../../__test-utils__/renderWithProviders';
import { buildSeatGameState } from '../../../__test-utils__/seatFixtures';
import { DecisionDockProvider, useDecisionDockClaim } from '../../ActionRail/DecisionDock';
import { GameIdProvider } from '../GameIdContext';
import { PendingTargetProvider } from '../PendingTargetContext';
import { RadialGestureProvider } from '../RadialMenu/activation/RadialGestureContext';
import landText from '../RadialMenu/lands/LandRadialMana.i18n.json';
import manaText from '../RadialMenu/lands/ManaChoice.i18n.json';
import HandSizeHoldDialog from './HandSizeHoldDialog';
import type { ManaChoiceRequest } from './useLandTapMana';
import type { TapAbilityChoiceRequest } from './useTapActivatedAbility';
import { slotRowsFor, useSeatChoiceDecisions, type ManaChoiceHandlers, type TapAbilityHandlers } from './seatChoiceDecisions';

const added: HTMLElement[] = [];
const BRIDGE = { current: null };

function addCard(cardId: number, owner = 1) {
  const el = document.createElement('div');
  el.setAttribute('data-card-id', String(cardId));
  el.setAttribute('data-card-owner', String(owner));
  el.setAttribute('data-card-zone', 'table');
  el.getBoundingClientRect = () => ({
    left: 300, top: 300, width: 100, height: 140, right: 400, bottom: 440, x: 300, y: 300, toJSON: () => ({}),
  });
  document.body.appendChild(el);
  added.push(el);
  return el;
}

const manaHandlers = () => ({
  onChoose: vi.fn(),
  onChooseForAll: vi.fn(),
  onUnpick: vi.fn(),
  onChooseX: vi.fn(),
  onChooseSacrifice: vi.fn(),
  onChooseSpend: vi.fn(),
  onDismiss: vi.fn(),
  onDismissAll: vi.fn(),
}) satisfies ManaChoiceHandlers;

const tapHandlers = () => ({ onChoose: vi.fn(), onDismiss: vi.fn(), onDismissAll: vi.fn() }) satisfies TapAbilityHandlers;

interface Props {
  mana?: ManaChoiceRequest | null;
  tap?: TapAbilityChoiceRequest | null;
  remaining?: number;
  enabled?: boolean;
  handlers?: ManaChoiceHandlers;
  tapHandlers?: TapAbilityHandlers;
}

function Seat({ mana = null, tap = null, remaining = 1, enabled = true, handlers, tapHandlers: th }: Props) {
  useSeatChoiceDecisions({
    enabled,
    playerId: 1,
    mana: { choice: mana, remaining, handlers: handlers ?? manaHandlers() },
    tapAbility: { choice: tap, remaining, handlers: th ?? tapHandlers() },
  });
  return null;
}

function CostPanel() {
  useDecisionDockClaim({ order: -10 });
  return null;
}

function Harness({ props, costPanel = false, picking = false }: { props: Props; costPanel?: boolean; picking?: boolean }) {
  return (
    <MotionConfig reducedMotion="always">
      <PendingTargetProvider value={picking ? ({ pending: { kind: 'test' } } as never) : null}>
        <GameIdProvider value={1}>
          <DecisionDockProvider>
            <RadialGestureProvider enabled blocked={false} bridge={BRIDGE}>
              <Seat {...props} />
              {costPanel && <CostPanel />}
            </RadialGestureProvider>
          </DecisionDockProvider>
        </GameIdProvider>
      </PendingTargetProvider>
    </MotionConfig>
  );
}

function setup(props: Props, costPanel = false, picking = false) {
  const preloadedState = buildSeatGameState({
    localPlayerId: 1,
    seats: [{ playerId: 1, name: 'Alice' }, { playerId: 2, name: 'Bob' }],
    automateCardEffects: true,
  });
  const utils = renderWithProviders(<Harness props={props} costPanel={costPanel} picking={picking} />, {
    preloadedState,
    webClient: createMockWebClient(),
  });
  return {
    ...utils,
    update: (next: Props, panel = costPanel, pick = picking) => utils.rerender(
      <Harness props={next} costPanel={panel} picking={pick} />,
    ),
  };
}

const item = (name: string | RegExp) => screen.getByRole('menuitem', { name });
const key = (k: string, init: KeyboardEventInit = {}) => act(() => {
  fireEvent.keyDown(window, { key: k, ...init });
});
const NAMES: Record<string, string> = { W: 'White', U: 'Blue', B: 'Black', R: 'Red', G: 'Green', C: 'Colorless' };
const color = (c: string) => item(NAMES[c]);
const caption = () => screen.getAllByTestId('radial-menu-step-caption').at(-1)!;

const FOUNTAIN: ManaChoiceRequest = { cardId: '10', cardName: 'Hallowed Fountain', options: ['W', 'U'], amount: 1 };

describe('slotRowsFor', () => {
  it('fits nine colour slots to a caption row and wraps the tenth', () => {
    expect(slotRowsFor(9)).toBe(1);
    expect(slotRowsFor(10)).toBe(2);
  });
});

describe('mana and tap-ability questions in the card pop-out', () => {
  beforeEach(() => {
    testI18n.addResourceBundle('en-US', 'translation', { ...manaText, ...landText }, true, true);
    vi.stubGlobal('ResizeObserver', class {
      observe() {}
      disconnect() {}
    });
    addCard(10);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    while (added.length > 0) {
      added.pop()?.remove();
    }
  });

  it('asks the colour on the card and answers by click', () => {
    const handlers = manaHandlers();
    setup({ mana: FOUNTAIN, remaining: 2, handlers });
    expect(screen.getByRole('menu')).toBeInTheDocument();
    fireEvent.click(color('U'));
    expect(handlers.onChoose).toHaveBeenCalledWith('U');
  });

  it('answers by letter key', () => {
    const handlers = manaHandlers();
    setup({ mana: FOUNTAIN, remaining: 2, handlers });
    key('w');
    expect(handlers.onChoose).toHaveBeenCalledWith('W');
  });

  it('offers the same-for-all chip only when the choice carries a valid batch colour', () => {
    const handlers = manaHandlers();
    const view = setup({ mana: FOUNTAIN, remaining: 2, handlers });
    expect(screen.queryByRole('menuitem', { name: 'Use White for all' })).not.toBeInTheDocument();

    view.update({ mana: { ...FOUNTAIN, sameAllColor: 'W' }, remaining: 2, handlers });
    fireEvent.click(item('Use White for all'));
    expect(handlers.onChooseForAll).toHaveBeenCalledWith('W');
    expect(handlers.onChoose).not.toHaveBeenCalled();
  });

  it('Skip all calls the dismiss-all handler alone', () => {
    const handlers = manaHandlers();
    setup({ mana: FOUNTAIN, remaining: 2, handlers });
    fireEvent.click(item('Skip all'));
    expect(handlers.onDismissAll).toHaveBeenCalledTimes(1);
    expect(handlers.onDismiss).not.toHaveBeenCalled();
  });

  it('Skip calls the dismiss handler alone', () => {
    const handlers = manaHandlers();
    setup({ mana: FOUNTAIN, remaining: 2, handlers });
    fireEvent.click(item('Skip'));
    expect(handlers.onDismiss).toHaveBeenCalledTimes(1);
    expect(handlers.onDismissAll).not.toHaveBeenCalled();
  });

  it('offers no Skip all when only one question is queued', () => {
    setup({ mana: FOUNTAIN, remaining: 1 });
    expect(screen.queryByRole('menuitem', { name: 'Skip all' })).not.toBeInTheDocument();
    expect(item('Skip')).toBeInTheDocument();
  });

  it('shows each option\'s effects only on the options they apply to', () => {
    setup({
      mana: {
        cardId: '10',
        cardName: 'Caves of Koilos',
        options: ['C', 'W', 'B'],
        amount: 1,
        optionDetails: [
          { color: 'C' },
          { color: 'W', selfDamage: 1 },
          { color: 'B', lifeCost: 2, triggerDamage: 3, sacrificesSelf: true, sacrificeCost: 'Creature' },
        ],
      },
    });
    expect(item('Colorless')).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: /^White.*1/ })).toBeInTheDocument();
    const black = screen.getByRole('menuitem', { name: /^Black/ }).getAttribute('aria-label') ?? '';
    expect(black).toMatch(/2/);
    expect(black).toMatch(/3/);
    expect(black.toLowerCase()).toContain('creature');
    expect(item('Colorless').getAttribute('aria-label')).not.toMatch(/\d/);
  });

  it('lists the sacrifice candidates and picks one by click or number key', () => {
    const handlers = manaHandlers();
    setup({
      mana: {
        cardId: '10',
        cardName: 'Ashnod\'s Altar',
        options: [],
        amount: 2,
        sacrifice: { candidates: [{ cardId: 21, name: 'Bear' }, { cardId: 22, name: 'Elf' }], cost: 'Creature' },
      },
      handlers,
    });
    fireEvent.click(item('Elf'));
    expect(handlers.onChooseSacrifice).toHaveBeenCalledWith(22);
    key('1');
    expect(handlers.onChooseSacrifice).toHaveBeenCalledWith(21);
  });

  it('lists the ways to pay the ability\'s cost and picks one by click or number key', () => {
    const handlers = manaHandlers();
    setup({
      mana: { cardId: '10', cardName: 'Mind Stone', options: [], amount: 1, spend: { options: ['W', 'UB'] } },
      handlers,
    });
    expect(screen.getAllByRole('menuitem')).toHaveLength(3);
    key('2');
    expect(handlers.onChooseSpend).toHaveBeenCalledWith('UB');
    fireEvent.click(screen.getAllByRole('menuitem')[0]);
    expect(handlers.onChooseSpend).toHaveBeenCalledWith('W');
  });

  it('offers every X from 0 to the available counters and answers by click or digit', () => {
    const handlers = manaHandlers();
    setup({
      mana: { cardId: '10', cardName: 'Any Storage', options: ['W', 'U'], amount: 1, x: { max: 3, available: 3 } },
      handlers,
    });
    expect(screen.getAllByRole('menuitem').filter((i) => i.getAttribute('aria-label')?.includes('X'))).toHaveLength(0);
    key('3');
    expect(handlers.onChooseX).toHaveBeenCalledWith(3);
    key('4');
    expect(handlers.onChooseX).toHaveBeenCalledTimes(1);
    key('0');
    expect(handlers.onChooseX).toHaveBeenLastCalledWith(0);
  });

  it('fills one slot per mana, unpicks the last by chip or Backspace, and stops taking colours when full', () => {
    const handlers = manaHandlers();
    const request: ManaChoiceRequest = {
      cardId: '10', cardName: 'Combo Storage', options: ['B', 'G'], amount: 2, combination: true, picks: ['B'],
    };
    const view = setup({ mana: request, handlers });
    expect(caption()).toHaveTextContent('1/2');
    key('g');
    expect(handlers.onChoose).toHaveBeenCalledWith('G');
    fireEvent.click(item('Undo last pick'));
    expect(handlers.onUnpick).toHaveBeenCalledTimes(1);
    key('Backspace');
    expect(handlers.onUnpick).toHaveBeenCalledTimes(2);
    view.update({ mana: { ...request, picks: ['B', 'G'] }, handlers });
    key('b');
    expect(handlers.onChoose).toHaveBeenCalledTimes(1);
  });

  it('shows the colours picked so far in order, with empty places for the rest, and nothing to click', () => {
    const request: ManaChoiceRequest = {
      cardId: '10', cardName: 'Combo Storage', options: ['B', 'G'], amount: 3, combination: true, picks: ['G', 'B'],
    };
    const view = setup({ mana: request });
    const group = within(caption()).getByRole('group');
    expect(group).toHaveAccessibleName(/Combo Storage.*2\/3/);
    const slots = within(group).getAllByTestId(/^mana-slot-/);
    expect(slots.map((slot) => slot.getAttribute('data-color') ?? 'empty')).toEqual(['G', 'B', 'empty']);
    expect(within(group).queryAllByRole('button')).toHaveLength(0);
    expect(screen.getAllByRole('menuitem').filter((i) => group.contains(i))).toHaveLength(0);
    view.update({ mana: { ...request, picks: ['G', 'B', 'G'] } });
    expect(within(caption()).getByRole('group')).toHaveAccessibleName(/3\/3/);
  });

  it('shows no slots for a choice that is not one colour per mana', () => {
    setup({ mana: FOUNTAIN });
    expect(within(caption()).queryByRole('group')).not.toBeInTheDocument();
    expect(screen.queryAllByTestId(/^mana-slot-/)).toHaveLength(0);
  });

  it('names the card in the X caption', () => {
    setup({ mana: { cardId: '10', cardName: 'Gemstone Mine', options: [], amount: 1, x: { max: 3, available: 3 } } });
    expect(caption()).toHaveTextContent('Gemstone Mine');
    expect(caption()).toHaveTextContent('0 to 3');
  });

  it('S skips a mana question and Just taps a tap ability, never with a modifier or a colour clash', () => {
    const handlers = manaHandlers();
    const view = setup({ mana: FOUNTAIN, remaining: 2, handlers });
    expect(item('Skip')).toHaveAttribute('aria-keyshortcuts', 'S');
    key('s', { ctrlKey: true });
    key('s', { altKey: true });
    key('s', { metaKey: true });
    key('S', { shiftKey: true });
    expect(handlers.onDismiss).not.toHaveBeenCalled();
    key('s');
    expect(handlers.onDismiss).toHaveBeenCalledTimes(1);
    expect(handlers.onDismissAll).not.toHaveBeenCalled();
    view.unmount();
    const th = tapHandlers();
    setup({ tap: { cardId: 10, cardName: 'Ability Card', abilities: [{
      index: 0, text: 'Draw', cost: 'T', isManaAbility: false, isCycling: false,
      zone: 'table', abilityKey: '', automated: true, reason: '',
    }] }, tapHandlers: th });
    expect(item('Just tap')).toHaveAttribute('aria-keyshortcuts', 'S');
    key('Escape');
    expect(th.onDismiss).not.toHaveBeenCalled();
    key('s');
    expect(th.onDismiss).toHaveBeenCalledTimes(1);
    expect(th.onChoose).not.toHaveBeenCalled();
  });

  it('is never skipped by Escape, a press elsewhere, or a key meant for the page', () => {
    const handlers = manaHandlers();
    setup({ mana: FOUNTAIN, remaining: 2, handlers });
    key('Escape');
    fireEvent.pointerDown(document.body);
    fireEvent.click(document.body);
    key('x');
    expect(screen.getByRole('menu')).toBeInTheDocument();
    expect(handlers.onDismiss).not.toHaveBeenCalled();
    expect(handlers.onDismissAll).not.toHaveBeenCalled();
    expect(handlers.onChoose).not.toHaveBeenCalled();
  });

  describe('an answer the seat ignores', () => {
    const later = () => act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    it('reopens the question that is still pending after a click, and not one that was answered', async () => {
      const handlers = manaHandlers();
      const view = setup({ mana: FOUNTAIN, remaining: 2, handlers });
      fireEvent.click(color('U'));
      expect(handlers.onChoose).toHaveBeenCalledWith('U');
      await later();
      expect(screen.getByRole('menu')).toBeInTheDocument();
      expect(handlers.onChoose).toHaveBeenCalledTimes(1);

      // This time the seat takes the answer: its queue moves on in the same step, and nothing reopens.
      fireEvent.click(color('W'));
      view.update({ mana: null, handlers });
      await later();
      expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    });

    it('reopens an ignored tap ability pick the same way', async () => {
      const th = tapHandlers();
      const abilities = [
        { index: 0, text: 'Pull missing counters', cost: 'T', isManaAbility: false, isCycling: false,
          zone: 'table', abilityKey: '', automated: true, reason: '' },
      ];
      setup({ tap: { cardId: 10, cardName: 'Ability Card', abilities }, tapHandlers: th });
      fireEvent.click(item('{T}: Pull missing counters'));
      expect(th.onChoose).toHaveBeenCalledWith(0);
      await later();
      expect(screen.getByRole('menu')).toBeInTheDocument();
    });

    it('keeps the question showing after an ignored key, and closes it once the seat takes the answer', async () => {
      const handlers = manaHandlers();
      const view = setup({ mana: FOUNTAIN, remaining: 2, handlers });
      key('u');
      expect(handlers.onChoose).toHaveBeenCalledWith('U');
      await later();
      expect(screen.getByRole('menu')).toBeInTheDocument();
      view.update({ mana: null, handlers });
      await later();
      expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    });
  });

  it('ignores letter keys typed into a text field and modified keys', () => {
    const handlers = manaHandlers();
    setup({ mana: FOUNTAIN, handlers });
    const input = document.createElement('input');
    document.body.appendChild(input);
    added.push(input);
    act(() => {
      fireEvent.keyDown(input, { key: 'w' });
    });
    key('w', { ctrlKey: true });
    expect(handlers.onChoose).not.toHaveBeenCalled();
  });

  it('shows the next question when the queue moves on, and closes when it empties', () => {
    const view = setup({ mana: FOUNTAIN, remaining: 2 });
    view.update({ mana: { ...FOUNTAIN, cardName: 'Watery Grave' }, remaining: 1 });
    expect(caption()).toHaveTextContent('Watery Grave');
    view.update({ mana: null, remaining: 0 });
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('adds Skip all when a second question joins the queue behind the one on screen', () => {
    const view = setup({ mana: FOUNTAIN, remaining: 1 });
    expect(screen.queryByRole('menuitem', { name: 'Skip all' })).not.toBeInTheDocument();
    view.update({ mana: FOUNTAIN, remaining: 2 });
    expect(item('Skip all')).toBeInTheDocument();
  });

  it('shows nothing in a read-only view or on another player\'s seat', () => {
    setup({ mana: FOUNTAIN, tap: { cardId: 10, cardName: 'X', abilities: [] }, enabled: false });
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('waits behind the cost panel and comes back with the picks intact once it closes', () => {
    const request: ManaChoiceRequest = {
      cardId: '10', cardName: 'Combo Storage', options: ['B', 'G'], amount: 2, combination: true, picks: ['B'],
    };
    const handlers = manaHandlers();
    const view = setup({ mana: request, handlers }, true);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    key('g');
    expect(handlers.onChoose).not.toHaveBeenCalled();
    view.update({ mana: request, handlers }, false);
    expect(caption()).toHaveTextContent('1/2');
    key('g');
    expect(handlers.onChoose).toHaveBeenCalledWith('G');
  });

  it('is hidden while a target pick is pending, answers nothing, and returns once the pick ends', () => {
    const handlers = manaHandlers();
    const view = setup({ mana: FOUNTAIN, handlers }, false, true);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    key('w');
    expect(handlers.onChoose).not.toHaveBeenCalled();
    view.update({ mana: FOUNTAIN, handlers }, false, false);
    expect(screen.getByRole('menu')).toBeInTheDocument();
    view.update({ mana: FOUNTAIN, handlers }, false, true);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    view.update({ mana: FOUNTAIN, handlers }, false, false);
    key('w');
    expect(handlers.onChoose).toHaveBeenCalledWith('W');
  });

  it('holds a tap ability question behind the cost panel and returns it afterwards', () => {
    const th = tapHandlers();
    const tap: TapAbilityChoiceRequest = {
      cardId: 10, cardName: 'Ability Card',
      abilities: [{
        index: 0, text: 'Draw', cost: 'T', isManaAbility: false, isCycling: false,
        zone: 'table', abilityKey: '', automated: true, reason: '',
      }],
    };
    const view = setup({ tap, tapHandlers: th }, true);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    key('s');
    expect(th.onDismiss).not.toHaveBeenCalled();
    view.update({ tap, tapHandlers: th }, false);
    expect(caption()).toHaveTextContent('Ability Card');
  });

  it('after a colour pick the seat moves on and the same question is never shown twice', async () => {
    const handlers = manaHandlers();
    const later = () => act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    const first: ManaChoiceRequest = {
      cardId: '10', cardName: 'Combo Storage', options: ['B', 'G'], amount: 2, combination: true, picks: [],
    };
    const view = setup({ mana: first, handlers });
    fireEvent.click(color('B'));
    // The seat takes the pick in the same step: the next request carries it.
    view.update({ mana: { ...first, picks: ['B'] }, handlers });
    await later();
    expect(screen.getAllByRole('menu')).toHaveLength(1);
    expect(within(caption()).getAllByTestId(/^mana-slot-/).map((s) => s.getAttribute('data-color') ?? 'empty'))
      .toEqual(['B', 'empty']);
    fireEvent.click(color('G'));
    view.update({ mana: null, handlers });
    await later();
    await later();
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(handlers.onChoose.mock.calls).toEqual([['B'], ['G']]);
  });

  describe('when the source card is not on screen', () => {
    it('still asks, anchored to the board, when the card has no element', () => {
      added.pop()?.remove();
      const handlers = manaHandlers();
      setup({ mana: FOUNTAIN, handlers });
      expect(screen.getByRole('menu')).toBeInTheDocument();
      fireEvent.click(color('W'));
      expect(handlers.onChoose).toHaveBeenCalledWith('W');
    });

    it('a question whose card has left the board can be skipped, and the one behind it is then asked on its card', () => {
      addCard(11);
      added.shift()?.remove();
      const handlers = manaHandlers();
      const gone: ManaChoiceRequest = { ...FOUNTAIN, cardId: '10' };
      const next: ManaChoiceRequest = { cardId: '11', cardName: 'Watery Grave', options: ['U', 'B'], amount: 1 };
      const view = setup({ mana: gone, remaining: 2, handlers });
      expect(caption()).toHaveTextContent('Hallowed Fountain');
      fireEvent.click(item('Skip'));
      expect(handlers.onDismiss).toHaveBeenCalledTimes(1);
      view.update({ mana: next, remaining: 1, handlers });
      expect(caption()).toHaveTextContent('Watery Grave');
      expect(screen.getAllByRole('menu')).toHaveLength(1);
    });

    it('anchors to the player\'s board element when there is one', () => {
      added.pop()?.remove();
      const seat = document.createElement('div');
      seat.setAttribute('data-player-seat', '1');
      seat.getBoundingClientRect = () => ({
        left: 10, top: 10, width: 600, height: 300, right: 610, bottom: 310, x: 10, y: 10, toJSON: () => ({}),
      });
      document.body.appendChild(seat);
      added.push(seat);
      setup({ mana: FOUNTAIN });
      expect(screen.getByRole('menu')).toBeInTheDocument();
    });

    it('scrolls a card that exists outside the viewport into view', () => {
      const card = added[0];
      card.getBoundingClientRect = () => ({
        left: 300, top: 9000, width: 100, height: 140, right: 400, bottom: 9140, x: 300, y: 9000, toJSON: () => ({}),
      });
      const scroll = vi.fn();
      card.scrollIntoView = scroll;
      setup({ mana: FOUNTAIN });
      expect(scroll).toHaveBeenCalled();
      expect(screen.getByRole('menu')).toBeInTheDocument();
    });
  });

  describe('tap abilities', () => {
    const ABILITIES = [
      { index: 0, text: 'Pull missing counters', cost: 'T', isManaAbility: false, isCycling: false,
        zone: 'table', abilityKey: '', automated: true, reason: '' },
      { index: 2, text: 'Draw and move counters', cost: 'U T', isManaAbility: false, isCycling: false,
        zone: 'table', abilityKey: '', automated: true, reason: '' },
    ];

    it('lists the abilities with cost and text, and activates by click or number key', () => {
      const th = tapHandlers();
      setup({ tap: { cardId: 10, cardName: 'Ability Card', abilities: ABILITIES }, tapHandlers: th });
      expect(item('{T}: Pull missing counters')).toBeInTheDocument();
      fireEvent.click(item('{U}, {T}: Draw and move counters'));
      expect(th.onChoose).toHaveBeenCalledWith(2);
      key('1');
      expect(th.onChoose).toHaveBeenCalledWith(0);
    });

    it('Just tap and Skip all call the same handlers as before, and Escape does neither', () => {
      const th = tapHandlers();
      setup({ tap: { cardId: 10, cardName: 'Ability Card', abilities: ABILITIES }, remaining: 2, tapHandlers: th });
      key('Escape');
      expect(th.onDismiss).not.toHaveBeenCalled();
      expect(th.onDismissAll).not.toHaveBeenCalled();
      fireEvent.click(item('Skip all'));
      expect(th.onDismissAll).toHaveBeenCalledTimes(1);
      expect(th.onDismiss).not.toHaveBeenCalled();
    });

    it('Just tap taps without activating anything', () => {
      const th = tapHandlers();
      setup({ tap: { cardId: 10, cardName: 'Ability Card', abilities: ABILITIES }, tapHandlers: th });
      fireEvent.click(item('Just tap'));
      expect(th.onDismiss).toHaveBeenCalledTimes(1);
      expect(th.onChoose).not.toHaveBeenCalled();
    });

    it('asks the mana question before the tap-ability question', () => {
      setup({ mana: FOUNTAIN, tap: { cardId: 10, cardName: 'Ability Card', abilities: ABILITIES } });
      expect(caption()).toHaveTextContent('Hallowed Fountain');
    });
  });

  describe('with the hand size pop-up due at the same time', () => {
    function setupBoth(handlers: ManaChoiceHandlers, tap?: TapAbilityChoiceRequest, th?: TapAbilityHandlers) {
      const preloadedState = buildSeatGameState({
        localPlayerId: 1,
        seats: [{ playerId: 1, name: 'Alice' }, { playerId: 2, name: 'Bob' }],
        automateCardEffects: true,
      });
      const game = preloadedState.games.games[1];
      game.started = true;
      game.players[1].zones.hand.cardCount = 9;
      game.handSizeAlert = { playerId: 1, count: 9, limit: 7, timeReceived: 1000 };
      const webClient = createMockWebClient();
      renderWithProviders(
        <MotionConfig reducedMotion="always">
          <GameIdProvider value={1}>
            <DecisionDockProvider>
              <RadialGestureProvider enabled blocked={false} bridge={BRIDGE}>
                <Seat mana={tap ? null : FOUNTAIN} tap={tap ?? null} handlers={handlers} tapHandlers={th} />
                <HandSizeHoldDialog />
              </RadialGestureProvider>
            </DecisionDockProvider>
          </GameIdProvider>
        </MotionConfig>,
        { preloadedState, webClient },
      );
      return webClient;
    }

    it('shows both, and Escape never skips the mana question', () => {
      const handlers = manaHandlers();
      setupBoth(handlers);
      expect(screen.getByRole('dialog')).toHaveTextContent('Hand size');
      expect(screen.getByRole('menu')).toBeInTheDocument();
      key('Escape');
      key('Escape');
      expect(screen.getByRole('menu')).toBeInTheDocument();
      expect(handlers.onDismiss).not.toHaveBeenCalled();
      expect(handlers.onDismissAll).not.toHaveBeenCalled();
    });

    it('answers the mana question while the hand size pop-up is open, and the pop-up stays', () => {
      const handlers = manaHandlers();
      const webClient = setupBoth(handlers);
      fireEvent.click(color('W'));
      expect(handlers.onChoose).toHaveBeenCalledWith('W');
      expect(webClient.request.game.keepHandSize).not.toHaveBeenCalled();
      expect(screen.getByRole('dialog')).toBeInTheDocument();
    });

    it('View board minimises only the hand size pop-up; the mana question stays and can still be answered', () => {
      const handlers = manaHandlers();
      const webClient = setupBoth(handlers);
      fireEvent.click(screen.getByRole('button', { name: 'MinimisablePopup.viewBoard' }));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(screen.getByTestId('popup-minimised-chip')).toBeInTheDocument();
      expect(screen.getByRole('menu')).toBeInTheDocument();
      expect(handlers.onDismiss).not.toHaveBeenCalled();
      expect(handlers.onDismissAll).not.toHaveBeenCalled();
      fireEvent.click(color('U'));
      expect(handlers.onChoose).toHaveBeenCalledWith('U');
      expect(webClient.request.game.keepHandSize).not.toHaveBeenCalled();
      fireEvent.click(screen.getByTestId('popup-minimised-chip'));
      expect(screen.getByRole('dialog')).toBeInTheDocument();
    });

    it('answers the hand size pop-up while the mana question is open, and the question stays', () => {
      const handlers = manaHandlers();
      const webClient = setupBoth(handlers);
      fireEvent.click(screen.getByRole('button', { name: 'Keep 9' }));
      expect(webClient.request.game.keepHandSize).toHaveBeenCalledTimes(1);
      expect(screen.getByRole('menu')).toBeInTheDocument();
      expect(handlers.onChoose).not.toHaveBeenCalled();
      expect(handlers.onDismiss).not.toHaveBeenCalled();
    });

    describe('with a tap ability question', () => {
      const ABILITY = {
        index: 0, text: 'Pull missing counters', cost: 'T', isManaAbility: false, isCycling: false,
        zone: 'table', abilityKey: '', automated: true, reason: '',
      };
      const TAP: TapAbilityChoiceRequest = { cardId: 10, cardName: 'Ability Card', abilities: [ABILITY] };

      it('shows both, and Escape neither skips the question nor closes the pop-up', () => {
        const th = tapHandlers();
        setupBoth(manaHandlers(), TAP, th);
        expect(screen.getByRole('dialog')).toHaveTextContent('Hand size');
        expect(screen.getByRole('menu')).toBeInTheDocument();
        key('Escape');
        key('Escape');
        expect(screen.getByRole('menu')).toBeInTheDocument();
        expect(screen.getByRole('dialog')).toBeInTheDocument();
        expect(th.onDismiss).not.toHaveBeenCalled();
        expect(th.onDismissAll).not.toHaveBeenCalled();
        expect(th.onChoose).not.toHaveBeenCalled();
      });

      it('answers the ability, and keeps the hand size hold answerable', () => {
        const th = tapHandlers();
        const webClient = setupBoth(manaHandlers(), TAP, th);
        fireEvent.click(item('{T}: Pull missing counters'));
        expect(th.onChoose).toHaveBeenCalledWith(0);
        expect(screen.getByRole('dialog')).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Keep 9' }));
        expect(webClient.request.game.keepHandSize).toHaveBeenCalledTimes(1);
        expect(th.onDismiss).not.toHaveBeenCalled();
      });
    });
  });
});

describe('sacrifice cost picked on the board', () => {
  const ALTAR: ManaChoiceRequest = {
    cardId: '10',
    cardName: 'Ashnod\'s Altar',
    options: [],
    amount: 2,
    sacrifice: {
      candidates: [{ cardId: 21, name: 'Goblin' }, { cardId: 22, name: 'Goblin' }, { cardId: 23, name: 'Elf' }],
      cost: 'Creature',
    },
  };

  beforeEach(() => {
    testI18n.addResourceBundle('en-US', 'translation', { ...manaText, ...landText }, true, true);
    vi.stubGlobal('ResizeObserver', class {
      observe() {}
      disconnect() {}
    });
    addCard(10);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    while (added.length > 0) {
      added.pop()?.remove();
    }
  });

  it('answers with the clicked card, telling two same-named tokens apart', () => {
    const handlers = manaHandlers();
    addCard(21);
    const second = addCard(22);
    addCard(23);
    setup({ mana: ALTAR, handlers });
    fireEvent.click(second);
    expect(handlers.onChooseSacrifice).toHaveBeenCalledTimes(1);
    expect(handlers.onChooseSacrifice).toHaveBeenCalledWith(22);
  });

  it('keeps only the caption and Skip in the pop-out, and numbers the eligible cards in the digit order', () => {
    addCard(21);
    addCard(22);
    addCard(23);
    setup({ mana: ALTAR });
    expect(caption()).toHaveTextContent(/sacrifice/i);
    expect(screen.getAllByRole('menuitem').map((chip) => chip.textContent)).toEqual(['Skip']);
    const pick = getBoardPick(1)!;
    expect(pick.owner).toBe(1);
    expect([...pick.cards]).toEqual([[21, 1], [22, 2], [23, 3]]);
  });

  it('ignores a click on a card that is not eligible, or on another player\'s card, or the source', () => {
    const handlers = manaHandlers();
    addCard(21);
    const other = addCard(30);
    const theirs = addCard(21, 2);
    const source = addCard(10);
    setup({ mana: ALTAR, handlers });
    fireEvent.click(other);
    fireEvent.click(theirs);
    fireEvent.click(source);
    fireEvent.click(document.body);
    expect(handlers.onChooseSacrifice).not.toHaveBeenCalled();
    expect(handlers.onDismiss).not.toHaveBeenCalled();
    expect(screen.getByRole('menu')).toBeInTheDocument();
  });

  it('answers by digit and skips with S, but not with Escape', () => {
    const handlers = manaHandlers();
    addCard(21);
    addCard(22);
    addCard(23);
    setup({ mana: ALTAR, handlers });
    key('Escape');
    expect(handlers.onDismiss).not.toHaveBeenCalled();
    key('2');
    expect(handlers.onChooseSacrifice).toHaveBeenCalledWith(22);
    key('s');
    expect(handlers.onDismiss).toHaveBeenCalledTimes(1);
  });

  it('falls back to a chip for a candidate with no element on screen', () => {
    const handlers = manaHandlers();
    addCard(21);
    setup({ mana: ALTAR, handlers });
    expect(screen.getAllByRole('menuitem').map((chip) => chip.textContent)).toEqual(['Goblin', 'Elf', 'Skip']);
    expect([...getBoardPick(1)!.cards.keys()]).toEqual([21]);
    fireEvent.click(item('Elf'));
    expect(handlers.onChooseSacrifice).toHaveBeenCalledWith(23);
  });

  it('keeps presses on an eligible card from starting a drag or an arrow, and leaves other cards alone', () => {
    addCard(21);
    const other = addCard(30);
    const reached = vi.fn();
    document.body.addEventListener('pointerdown', reached);
    document.body.addEventListener('mousedown', reached);
    setup({ mana: ALTAR });
    fireEvent.pointerDown(added.find((el) => el.getAttribute('data-card-id') === '21')!);
    fireEvent.mouseDown(added.find((el) => el.getAttribute('data-card-id') === '21')!);
    expect(reached).not.toHaveBeenCalled();
    fireEvent.pointerDown(other);
    fireEvent.mouseDown(other);
    expect(reached).toHaveBeenCalledTimes(2);
    document.body.removeEventListener('pointerdown', reached);
    document.body.removeEventListener('mousedown', reached);
  });

  it('answers at most once, however often the card is clicked', () => {
    const handlers = manaHandlers();
    const card = addCard(21);
    setup({ mana: ALTAR, handlers });
    fireEvent.click(card);
    fireEvent.click(card);
    expect(handlers.onChooseSacrifice).toHaveBeenCalledTimes(1);
  });

  it('does not highlight or answer while a target pick or the cost panel has the question held back', () => {
    const handlers = manaHandlers();
    const card = addCard(21);
    setup({ mana: ALTAR, handlers }, false, true);
    expect(getBoardPick(1)).toBeNull();
    fireEvent.click(card);
    expect(handlers.onChooseSacrifice).not.toHaveBeenCalled();
  });

  it('looks the candidates up again when a card leaves the table', async () => {
    const handlers = manaHandlers();
    addCard(21);
    const leaving = addCard(22);
    addCard(23);
    setup({ mana: ALTAR, handlers });
    expect([...getBoardPick(1)!.cards.keys()]).toEqual([21, 22, 23]);
    act(() => leaving.remove());
    await waitFor(() => expect([...getBoardPick(1)!.cards.keys()]).toEqual([21, 23]));
    fireEvent.click(item('Goblin'));
    expect(handlers.onChooseSacrifice).toHaveBeenCalledWith(22);
  });

  it('clears the board highlight when the question is gone', () => {
    addCard(21);
    const view = setup({ mana: ALTAR });
    expect(getBoardPick(1)).not.toBeNull();
    view.update({ mana: null });
    expect(getBoardPick(1)).toBeNull();
  });
});
