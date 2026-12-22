import { act, fireEvent, render, screen } from '@testing-library/react';
import { MotionConfig } from 'motion/react';
import { useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ZoneName } from '@autotrice/sockatrice';

import { LONG_PRESS_MS } from '../../../../hooks/touchGesture';
import RadialMenu from '../RadialMenu';
import type { RadialOption, RadialStep } from '../radialMenu.types';
import { RADIAL_ACTIVATION_MODES, RADIAL_DRAG_THRESHOLD_PX, RADIAL_HOVER_DWELL_MS, type RadialActivationMode } from './radialModes';
import type { RadialSource } from './radialSources';
import { useRadialGestures, type RadialGestures } from './useRadialGestures';

/**
 * The pop-out as a player meets it: the gesture layer and the rendered menu together, for each activation mode.
 * (Placement, paging and step logic have their own specs; this one is about how the pop-out opens, picks and closes.)
 */

const ANCHOR = { left: 450, top: 300, width: 100, height: 100 };
const CENTER = { x: 500, y: 350 };
const WITH_OPTIONS = 10;
const WITH_MANY = 12;
const WITH_SIX = 13;
const PLAIN = 11;
const added: HTMLElement[] = [];

function cardElement(cardId: number): HTMLElement {
  const el = document.createElement('div');
  el.setAttribute('data-card-id', String(cardId));
  el.setAttribute('data-card-owner', '1');
  el.setAttribute('data-card-zone', ZoneName.TABLE);
  el.getBoundingClientRect = () => ({
    ...ANCHOR, x: ANCHOR.left, y: ANCHOR.top, right: ANCHOR.left + ANCHOR.width, bottom: ANCHOR.top + ANCHOR.height,
    toJSON: () => ({}),
  });
  document.body.appendChild(el);
  added.push(el);
  return el;
}

const orb = (id: string): RadialOption => ({ id, label: `Add ${id}`, icon: id });
const chip = (n: number): RadialOption => ({ id: `ability-${n}`, label: `Ability ${n}`, icon: null, chip: true });
const ORBS = ['W', 'U', 'B'].map(orb);
const MANY = Array.from({ length: 8 }, (_, i) => chip(i + 1));
const SECOND_STEP: RadialStep = { caption: 'Pick one', options: [orb('W1'), orb('W2')] };

let gestures: RadialGestures;
const onCommit = vi.fn<RadialSource['onCommit']>();

const source: RadialSource = {
  options: (card) => {
    if (card.cardId === WITH_OPTIONS) {
      return ORBS;
    }
    if (card.cardId === WITH_SIX) {
      return MANY.slice(0, 6);
    }
    return card.cardId === WITH_MANY ? MANY : null;
  },
  onCommit: (card, option) => {
    onCommit(card, option);
    return option.id === 'W' ? SECOND_STEP : undefined;
  },
};

function Harness({ mode }: { mode: RadialActivationMode }) {
  gestures = useRadialGestures({ enabled: true, moreLabel: 'More' });
  const { registry, setMode } = gestures;
  useEffect(() => registry.register(source), [registry]);
  useEffect(() => setMode(mode), [setMode, mode]);
  return (
    <MotionConfig reducedMotion="always">
      <button type="button">outside</button>
      <RadialMenu controller={gestures.controller} label="Pop-out" backLabel="Back" />
    </MotionConfig>
  );
}

function setup(mode: RadialActivationMode) {
  render(<Harness mode={mode} />);
  return { land: cardElement(WITH_OPTIONS), many: cardElement(WITH_MANY), six: cardElement(WITH_SIX), plain: cardElement(PLAIN) };
}

const menu = () => screen.queryByRole('menu');
const items = () => screen.getAllByRole('menuitem').map((item) => item.getAttribute('aria-label') ?? item.textContent);
const click = (target: Element) => {
  let claimed = false;
  act(() => {
    claimed = gestures.claimCardClick({ target, clientX: CENTER.x, clientY: CENTER.y });
  });
  return claimed;
};
const mouseDown = (button: number, target: Element) =>
  ({
    button, target, clientX: CENTER.x, clientY: CENTER.y, screenX: CENTER.x, screenY: CENTER.y,
  }) as unknown as React.MouseEvent<HTMLElement>;
const press = (button: number, target: Element) => {
  let claimed = false;
  act(() => {
    claimed = gestures.handleBoardMouseDown(mouseDown(button, target));
  });
  return claimed;
};
const dragAway = (button: number) => act(() => {
  fireEvent.mouseMove(window, { clientX: CENTER.x + RADIAL_DRAG_THRESHOLD_PX + 20, clientY: CENTER.y, buttons: button === 2 ? 2 : 4 });
});
const release = (button: number) => act(() => {
  fireEvent.mouseUp(window, { button, clientX: CENTER.x, clientY: CENTER.y });
});
const hoverOn = (target: Element) => {
  act(() => {
    fireEvent.pointerMove(target, { pointerType: 'mouse', buttons: 0, clientX: CENTER.x, clientY: CENTER.y });
  });
  act(() => {
    vi.advanceTimersByTime(RADIAL_HOVER_DWELL_MS + 10);
  });
};
const touch = { pointerType: 'touch', isPrimary: true, pointerId: 5 };
const longPress = (target: Element) => {
  act(() => {
    fireEvent.pointerDown(target, { ...touch, clientX: CENTER.x, clientY: CENTER.y });
  });
  act(() => {
    vi.advanceTimersByTime(LONG_PRESS_MS + 10);
  });
};

beforeEach(() => {
  vi.useFakeTimers();
  onCommit.mockClear();
});

afterEach(() => {
  added.splice(0).forEach((el) => el.remove());
  fireEvent.pointerDown(window);
  vi.useRealTimers();
});

describe('how a pop-out opens, per activation mode', () => {
  it('lists the five modes this spec covers', () => {
    expect([...RADIAL_ACTIVATION_MODES].sort()).toEqual(['hover', 'leftClick', 'middleDrag', 'off', 'rightDrag']);
  });

  it('leftClick: a click on a card with options opens it, and sends nothing yet', () => {
    const { land } = setup('leftClick');
    expect(click(land)).toBe(true);
    expect(menu()).toBeInTheDocument();
    expect(items()).toEqual(['Add W', 'Add U', 'Add B']);
    expect(onCommit).not.toHaveBeenCalled();
  });

  it('rightDrag: a right press that moves opens it, and a release over nothing sends nothing', () => {
    const { land } = setup('rightDrag');
    expect(press(2, land)).toBe(true);
    expect(menu()).not.toBeInTheDocument();
    dragAway(2);
    expect(menu()).toBeInTheDocument();
    release(2);
    expect(menu()).not.toBeInTheDocument();
    expect(onCommit).not.toHaveBeenCalled();
  });

  it('middleDrag: a middle press that moves opens it', () => {
    const { land } = setup('middleDrag');
    expect(press(1, land)).toBe(false);
    dragAway(1);
    expect(menu()).toBeInTheDocument();
    release(1);
    expect(onCommit).not.toHaveBeenCalled();
  });

  it('hover: resting on the card opens it after the dwell, and not before', () => {
    const { land } = setup('hover');
    act(() => {
      fireEvent.pointerMove(land, { pointerType: 'mouse', buttons: 0, clientX: CENTER.x, clientY: CENTER.y });
    });
    act(() => {
      vi.advanceTimersByTime(RADIAL_HOVER_DWELL_MS - 100);
    });
    expect(menu()).not.toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(110);
    });
    expect(menu()).toBeInTheDocument();
  });

  it('off: no gesture opens anything, and none is claimed', () => {
    const { land } = setup('off');
    expect(click(land)).toBe(false);
    expect(press(2, land)).toBe(false);
    expect(press(1, land)).toBe(false);
    dragAway(2);
    hoverOn(land);
    longPress(land);
    expect(menu()).not.toBeInTheDocument();
    expect(onCommit).not.toHaveBeenCalled();
  });

  it.each(['leftClick', 'rightDrag', 'middleDrag', 'hover'] as const)(
    '%s: a gesture of another mode does not open the menu',
    (mode) => {
      const { land } = setup(mode);
      if (mode !== 'leftClick') {
        expect(click(land)).toBe(false);
      }
      if (mode !== 'rightDrag') {
        expect(press(2, land)).toBe(false);
      }
      if (mode !== 'hover') {
        hoverOn(land);
      }
      expect(menu()).not.toBeInTheDocument();
    },
  );
});

describe('a card without options keeps its ordinary behaviour', () => {
  it.each(RADIAL_ACTIVATION_MODES)('%s: clicks, presses and holds are not claimed, and no menu opens', (mode) => {
    const { plain } = setup(mode);
    expect(click(plain)).toBe(false);
    expect(gestures.ownsCardClick({ target: plain })).toBe(false);
    expect(press(2, plain)).toBe(false);
    expect(press(1, plain)).toBe(false);
    dragAway(2);
    hoverOn(plain);
    longPress(plain);
    expect(menu()).not.toBeInTheDocument();
    expect(gestures.ownsTouchPress(new PointerEvent('pointerdown', { pointerId: touch.pointerId }))).toBe(false);
    const contextMenu = vi.fn();
    plain.addEventListener('contextmenu', contextMenu);
    fireEvent.contextMenu(plain);
    expect(contextMenu).toHaveBeenCalledTimes(1);
  });

  it('leaves the card\'s own right-click context menu alone in rightDrag mode', () => {
    const { plain } = setup('rightDrag');
    const contextMenu = vi.fn();
    plain.addEventListener('contextmenu', contextMenu);
    expect(press(2, plain)).toBe(false);
    release(2);
    fireEvent.contextMenu(plain);
    expect(contextMenu).toHaveBeenCalledTimes(1);
  });
});

describe('touch', () => {
  const lift = (target: Element, x = CENTER.x, y = CENTER.y) => act(() => {
    fireEvent.pointerUp(target, { ...touch, clientX: x, clientY: y });
  });

  it('a long press opens the pop-out, and lifting without moving leaves it to the card\'s own context menu', () => {
    const { land } = setup('leftClick');
    const contextMenu = vi.fn();
    land.addEventListener('contextmenu', contextMenu);
    longPress(land);
    expect(menu()).toBeInTheDocument();
    lift(land);
    expect(menu()).not.toBeInTheDocument();
    expect(onCommit).not.toHaveBeenCalled();
    expect(contextMenu).toHaveBeenCalledTimes(1);
  });

  it('a tap on the card opens it, a tap on an option picks it and closes, and the card is not tapped as well', () => {
    const { land } = setup('leftClick');
    expect(click(land)).toBe(true);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Add U' }));
    expect(onCommit).toHaveBeenCalledExactlyOnceWith(
      { playerId: 1, zone: ZoneName.TABLE, cardId: WITH_OPTIONS },
      expect.objectContaining({ id: 'U' }),
    );
    expect(menu()).not.toBeInTheDocument();
  });

  it('a tap outside cancels and sends nothing', () => {
    const { land } = setup('leftClick');
    click(land);
    expect(menu()).toBeInTheDocument();
    act(() => {
      fireEvent.pointerDown(screen.getByRole('button', { name: 'outside' }), { ...touch, pointerId: 6, clientX: 5, clientY: 5 });
    });
    expect(menu()).not.toBeInTheDocument();
    expect(onCommit).not.toHaveBeenCalled();
  });

  it('a tap inside the ring does not close it', () => {
    const { land } = setup('leftClick');
    click(land);
    const first = screen.getAllByRole('menuitem')[0];
    act(() => {
      fireEvent.pointerDown(first, { ...touch, pointerId: 6, clientX: 5, clientY: 5 });
    });
    expect(menu()).toBeInTheDocument();
  });

  it.each(['rightDrag', 'middleDrag', 'hover'] as const)('%s: a long press then a drag onto an option picks it on lift', (mode) => {
    const { land } = setup(mode);
    longPress(land);
    expect(menu()).toBeInTheDocument();
    act(() => {
      fireEvent.pointerMove(document.body, { ...touch, clientX: CENTER.x + 6, clientY: CENTER.y - 90 });
    });
    const highlighted = screen.getAllByRole('menuitem').find((item) => item.getAttribute('data-highlighted') === 'true');
    expect(highlighted).toBeDefined();
    lift(document.body, CENTER.x + 6, CENTER.y - 90);
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(menu()).not.toBeInTheDocument();
  });

  it('a second finger ends the hold and cancels, sending nothing', () => {
    const { land } = setup('leftClick');
    longPress(land);
    act(() => {
      fireEvent.pointerDown(document.body, { pointerType: 'touch', isPrimary: false, pointerId: 9, clientX: 20, clientY: 20 });
    });
    expect(menu()).not.toBeInTheDocument();
    expect(onCommit).not.toHaveBeenCalled();
  });
});

describe('keyboard', () => {
  const key = (name: string) => act(() => {
    fireEvent.keyDown(screen.getByRole('menu'), { key: name });
  });
  const highlighted = () => screen.getAllByRole('menuitem').find((item) => item.getAttribute('data-highlighted') === 'true');

  it('arrows move the highlight and wrap, Enter picks it', () => {
    const { land } = setup('leftClick');
    click(land);
    key('ArrowRight');
    expect(highlighted()).toHaveAccessibleName('Add W');
    key('ArrowRight');
    expect(highlighted()).toHaveAccessibleName('Add U');
    key('ArrowLeft');
    key('ArrowLeft');
    expect(highlighted()).toHaveAccessibleName('Add B');
    key('ArrowUp');
    expect(highlighted()).toHaveAccessibleName('Add U');
    key('ArrowDown');
    expect(highlighted()).toHaveAccessibleName('Add B');
    key('Enter');
    expect(onCommit).toHaveBeenCalledExactlyOnceWith(expect.anything(), expect.objectContaining({ id: 'B' }));
    expect(menu()).not.toBeInTheDocument();
  });

  it('Space picks the highlighted option, like Enter', () => {
    const { land } = setup('leftClick');
    click(land);
    key('ArrowRight');
    key('ArrowRight');
    key(' ');
    expect(onCommit).toHaveBeenCalledExactlyOnceWith(expect.anything(), expect.objectContaining({ id: 'U' }));
    expect(menu()).not.toBeInTheDocument();
  });

  it('Enter with nothing highlighted cancels and sends nothing', () => {
    const { land } = setup('leftClick');
    click(land);
    key('Enter');
    expect(menu()).not.toBeInTheDocument();
    expect(onCommit).not.toHaveBeenCalled();
  });

  it('Backspace goes Back from a follow-up step to the first, which is still asked, and Escape then cancels everything', () => {
    const { land } = setup('leftClick');
    click(land);
    key('ArrowRight');
    key('Enter');
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('radial-menu-step-caption')).toHaveTextContent('Pick one');
    expect(items()).toEqual(['Add W1', 'Add W2']);

    act(() => {
      fireEvent.keyDown(window, { key: 'Backspace' });
    });
    expect(items()).toEqual(['Add W', 'Add U', 'Add B']);
    expect(onCommit).toHaveBeenCalledTimes(1);

    act(() => {
      fireEvent.keyDown(window, { key: 'Escape' });
    });
    expect(menu()).not.toBeInTheDocument();
    expect(onCommit).toHaveBeenCalledTimes(1);
  });

  it('Escape closes a hover pop-out without sending anything', () => {
    const hover = setup('hover');
    hoverOn(hover.land);
    expect(menu()).toBeInTheDocument();
    act(() => {
      fireEvent.keyDown(window, { key: 'Escape' });
    });
    expect(menu()).not.toBeInTheDocument();
    expect(onCommit).not.toHaveBeenCalled();
  });
});

describe('More, through the gesture layer', () => {
  it('shows five chips and More for eight, pages without sending, and then picks a chip from page two', () => {
    const { many } = setup('leftClick');
    click(many);
    expect(items()).toEqual(['Ability 1', 'Ability 2', 'Ability 3', 'Ability 4', 'Ability 5', 'More']);

    fireEvent.click(screen.getByRole('menuitem', { name: 'More' }));
    expect(items()).toEqual(['Ability 6', 'Ability 7', 'Ability 8', 'More']);
    expect(onCommit).not.toHaveBeenCalled();
    expect(menu()).toBeInTheDocument();

    fireEvent.click(screen.getByRole('menuitem', { name: 'Ability 7' }));
    expect(onCommit).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ cardId: WITH_MANY }),
      expect.objectContaining({ id: 'ability-7' }),
    );
    expect(menu()).not.toBeInTheDocument();
  });

  it('a card with exactly six chips shows them all and no More', () => {
    const { six } = setup('leftClick');
    click(six);
    expect(items()).toHaveLength(6);
    expect(screen.queryByRole('menuitem', { name: 'More' })).not.toBeInTheDocument();
  });
});
