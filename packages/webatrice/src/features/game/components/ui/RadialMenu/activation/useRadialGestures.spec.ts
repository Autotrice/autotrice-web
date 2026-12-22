import { act, fireEvent, renderHook } from '@testing-library/react';
import { ZoneName } from '@autotrice/sockatrice';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { LONG_PRESS_MS } from '../../../../hooks/touchGesture';
import { DEFAULT_RADIAL_SIZING, layoutArcMenu } from '../radialGeometry';
import type { RadialOption, RadialStep } from '../radialMenu.types';
import { DEFAULT_RADIAL_ACTIVATION_MODE, RADIAL_HOVER_DWELL_MS, type RadialActivationMode } from './radialModes';
import type { RadialCardRef, RadialSource } from './radialSources';
import { useRadialGestures, type UseRadialGesturesArgs } from './useRadialGestures';

// The saved mode (#711) is covered by useRadialGestures.mode.spec.ts; here every test starts from the default, and a
// mode picked with setMode is never written to the shared settings storage another test would read back.
vi.mock('@app/hooks', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@app/hooks')>();
  const { PREFERENCE_DEFAULTS } = await import('@app/types');
  return {
    ...actual,
    usePreference: (key: keyof typeof PREFERENCE_DEFAULTS) => PREFERENCE_DEFAULTS[key],
    savePreferences: async () => false,
  };
});

const ANCHOR = { left: 450, top: 300, width: 100, height: 100 };
const CENTER = { x: 500, y: 350 };
const LAND_ID = 10;
const PLAIN_ID = 11;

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

/** Stub provider: card 10 makes W/U/B, anything else has no radial menu. */
const OPTIONS: RadialOption[] = ['W', 'U', 'B'].map((color) => ({ id: color, label: `Add ${color}`, icon: color }));
const layout = layoutArcMenu(
  ANCHOR,
  OPTIONS.map(() => false),
  { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight },
  DEFAULT_RADIAL_SIZING,
);
const ORB = layout.options[0];

const LAND_REF: RadialCardRef = { playerId: 1, zone: ZoneName.TABLE, cardId: LAND_ID };

function setup(mode: RadialActivationMode = 'rightDrag', args: Partial<UseRadialGesturesArgs> = {}) {
  const onCommit = vi.fn();
  const closeBigPreview = vi.fn();
  const cancelPointerPresses = vi.fn();
  const source: RadialSource = { options: (card) => (card.cardId === LAND_ID ? OPTIONS : null), onCommit };
  const hook = renderHook(() => useRadialGestures({ enabled: true, closeBigPreview, cancelPointerPresses, moreLabel: 'More', ...args }));
  act(() => {
    hook.result.current.registry.register(source);
    hook.result.current.setMode(mode);
  });
  const land = cardElement(LAND_ID);
  const plain = cardElement(PLAIN_ID);
  const isOpen = () => hook.result.current.controller.session !== null;
  return { ...hook, onCommit, closeBigPreview, cancelPointerPresses, land, plain, isOpen };
}

type Result = ReturnType<typeof setup>['result'];

const mouseDown = (button: number, target: Element, x = CENTER.x, y = CENTER.y) =>
  ({ button, target, clientX: x, clientY: y, screenX: x, screenY: y }) as unknown as React.MouseEvent<HTMLElement>;

function press(result: Result, button: number, target: Element) {
  let claimed = false;
  act(() => {
    claimed = result.current.handleBoardMouseDown(mouseDown(button, target));
  });
  return claimed;
}

/** A move with `button` (2 right, 1 middle) still held. */
const moveMouse = (x: number, y: number, button = 2) => act(() => {
  fireEvent.mouseMove(window, { clientX: x, clientY: y, buttons: button === 2 ? 2 : 4 });
});
const releaseMouse = (button: number, x: number, y: number) => act(() => {
  fireEvent.mouseUp(window, { button, clientX: x, clientY: y });
});

/** A browser contextmenu (not one the gesture sent): returns whether it got through to the card's listener. */
function nativeContextMenu(target: Element) {
  const seen = vi.fn();
  target.addEventListener('contextmenu', seen);
  fireEvent.contextMenu(target);
  target.removeEventListener('contextmenu', seen);
  return seen.mock.calls.length > 0;
}

afterEach(() => {
  added.splice(0).forEach((el) => el.remove());
  // Ends any after-gesture guard still eating contextmenu or click events.
  fireEvent.pointerDown(window);
  vi.useRealTimers();
});

describe('right-click and drag', () => {
  it('owns a right press on a card with options: dragging opens the menu, releasing over an orb commits', () => {
    const { result, land, onCommit, isOpen } = setup();

    expect(result.current.mode).toBe('rightDrag');
    expect(press(result, 2, land)).toBe(true);
    expect(isOpen()).toBe(false);
    moveMouse(CENTER.x + 3, CENTER.y);
    expect(isOpen()).toBe(false);
    moveMouse(ORB.x, ORB.y);
    expect(isOpen()).toBe(true);
    releaseMouse(2, ORB.x, ORB.y);

    expect(onCommit).toHaveBeenCalledExactlyOnceWith(LAND_REF, OPTIONS[0]);
    expect(isOpen()).toBe(false);
    // The drag's own contextmenu never opens the card menu.
    expect(nativeContextMenu(land)).toBe(false);
  });

  it('cancels a release in the dead zone, and a drag out of the pop-out never becomes an arrow', () => {
    const { result, land, onCommit, isOpen } = setup();

    expect(press(result, 2, land)).toBe(true);
    moveMouse(CENTER.x + 10, CENTER.y);
    expect(isOpen()).toBe(true);
    releaseMouse(2, CENTER.x + 10, CENTER.y);
    expect(onCommit).not.toHaveBeenCalled();

    // Way past the pop-out: still the menu's gesture (the caller skipped the arrow drag), and nothing is picked.
    expect(press(result, 2, land)).toBe(true);
    moveMouse(CENTER.x + 600, CENTER.y);
    releaseMouse(2, CENTER.x + 600, CENTER.y);
    expect(onCommit).not.toHaveBeenCalled();
    expect(isOpen()).toBe(false);
  });

  it('keeps a still right-click a right-click: the card menu opens once, on release', () => {
    const { result, land, isOpen } = setup();
    const menu = vi.fn();
    land.addEventListener('contextmenu', menu);

    expect(press(result, 2, land)).toBe(true);
    // Linux and macOS raise contextmenu on press: eaten, so the menu does not open twice.
    expect(nativeContextMenu(land)).toBe(false);
    releaseMouse(2, CENTER.x + 1, CENTER.y);
    expect(menu).toHaveBeenCalledTimes(1);
    expect(menu.mock.calls[0][0]).toMatchObject({ clientX: CENTER.x, clientY: CENTER.y });
    // Windows raises it after release: eaten too.
    expect(nativeContextMenu(land)).toBe(false);
    expect(menu).toHaveBeenCalledTimes(1);
    expect(isOpen()).toBe(false);
  });

  it('leaves right presses on cards without options, and other buttons, to the arrow drag', () => {
    const { result, land, plain } = setup();

    expect(press(result, 2, plain)).toBe(false);
    expect(press(result, 0, land)).toBe(false);
    expect(press(result, 1, land)).toBe(false);
    expect(nativeContextMenu(plain)).toBe(true);
  });

  it('drops a press whose release never arrived, so later right-clicks are not eaten or redirected', () => {
    const { result, land, plain, isOpen } = setup();

    press(result, 2, land);
    moveMouse(ORB.x, ORB.y);
    expect(isOpen()).toBe(true);
    // The window lost focus with the button down: the release will never come.
    act(() => {
      fireEvent.blur(window);
    });
    expect(isOpen()).toBe(false);
    expect(nativeContextMenu(plain)).toBe(true);

    // A release lost some other way: the next right press replaces the stale one instead of being refused.
    press(result, 2, land);
    const menu = vi.fn();
    land.addEventListener('contextmenu', menu);
    expect(press(result, 2, land)).toBe(true);
    releaseMouse(2, CENTER.x, CENTER.y);
    // The still right-click opens the card menu once: the stale press sent nothing of its own.
    expect(menu).toHaveBeenCalledTimes(1);
  });

  it('Escape mid-drag closes the menu and the release does nothing', () => {
    const { result, land, onCommit, isOpen } = setup();

    press(result, 2, land);
    moveMouse(ORB.x, ORB.y);
    act(() => {
      fireEvent.keyDown(window, { key: 'Escape' });
    });
    expect(isOpen()).toBe(false);
    releaseMouse(2, ORB.x, ORB.y);
    expect(onCommit).not.toHaveBeenCalled();
  });
});

describe('off', () => {
  it('claims nothing in any gesture, so behaviour is as before', () => {
    const { result, land, isOpen } = setup('off');

    expect(press(result, 2, land)).toBe(false);
    expect(press(result, 1, land)).toBe(false);
    expect(result.current.claimCardClick({ target: land, clientX: CENTER.x, clientY: CENTER.y })).toBe(false);
    expect(result.current.ownsCardClick({ target: land })).toBe(false);
    vi.useFakeTimers();
    fireEvent.pointerDown(land, { pointerType: 'touch', isPrimary: true, pointerId: 3, clientX: CENTER.x, clientY: CENTER.y });
    act(() => {
      vi.advanceTimersByTime(LONG_PRESS_MS + 10);
    });
    expect(isOpen()).toBe(false);
    expect(nativeContextMenu(land)).toBe(true);
  });
});

describe('middle-click and drag', () => {
  it('leaves a still middle hold to the big preview; moving opens the menu in its place', () => {
    const { result, land, onCommit, closeBigPreview, isOpen } = setup('middleDrag');

    // Not claimed: SeatCard's middle-hold preview still runs on the same press.
    expect(press(result, 1, land)).toBe(false);
    moveMouse(CENTER.x + 2, CENTER.y, 1);
    expect(isOpen()).toBe(false);
    expect(closeBigPreview).not.toHaveBeenCalled();
    moveMouse(ORB.x, ORB.y, 1);
    expect(isOpen()).toBe(true);
    expect(closeBigPreview).toHaveBeenCalledTimes(1);
    releaseMouse(1, ORB.x, ORB.y);
    expect(onCommit).toHaveBeenCalledExactlyOnceWith(LAND_REF, OPTIONS[0]);
  });

  it('gives right-drag back to arrows', () => {
    const { result, land } = setup('middleDrag');
    expect(press(result, 2, land)).toBe(false);
  });
});

describe('left-click select', () => {
  it('opens on a click instead of tapping, picks by hovering, commits on an orb click', () => {
    const { result, land, plain, onCommit, isOpen } = setup('leftClick');

    expect(result.current.claimCardClick({ target: plain, clientX: CENTER.x, clientY: CENTER.y })).toBe(false);
    expect(result.current.ownsCardClick({ target: plain })).toBe(false);
    expect(result.current.ownsCardClick({ target: land })).toBe(true);
    let claimed = false;
    act(() => {
      claimed = result.current.claimCardClick({ target: land, clientX: CENTER.x, clientY: CENTER.y });
    });
    expect(claimed).toBe(true);
    expect(isOpen()).toBe(true);
    act(() => {
      fireEvent.pointerMove(document.body, { pointerType: 'mouse', clientX: ORB.x, clientY: ORB.y });
    });
    expect(result.current.controller.session?.highlighted).toBe(0);
    act(() => result.current.controller.commit());
    expect(onCommit).toHaveBeenCalledExactlyOnceWith(LAND_REF, OPTIONS[0]);
    // Right-drag stays with arrows in this mode.
    expect(press(result, 2, land)).toBe(false);
  });

  it('closes on a press away from the pop-out, and a press on the same card closes it without reopening', () => {
    const { result, land, isOpen } = setup('leftClick');
    const click = { target: land, clientX: CENTER.x, clientY: CENTER.y };

    act(() => {
      result.current.claimCardClick(click);
    });
    act(() => {
      fireEvent.pointerDown(document.body, { pointerType: 'mouse', button: 0 });
    });
    expect(isOpen()).toBe(false);

    act(() => {
      result.current.claimCardClick(click);
    });
    act(() => {
      fireEvent.pointerDown(land, { pointerType: 'mouse', button: 0 });
    });
    expect(isOpen()).toBe(false);
    let claimed = false;
    act(() => {
      claimed = result.current.claimCardClick(click);
    });
    // The press's own click is spent closing the menu: no tap, no reopen.
    expect(claimed).toBe(true);
    expect(isOpen()).toBe(false);
  });

  describe('a press on the dimmed board only dismisses', () => {
    let now = 1000;
    beforeEach(() => {
      now = 1000;
      vi.spyOn(performance, 'now').mockImplementation(() => now);
    });
    afterEach(() => {
      vi.restoreAllMocks();
    });
    const openOn = (result: Result, land: Element) => act(() => {
      result.current.claimCardClick({ target: land, clientX: CENTER.x, clientY: CENTER.y });
    });

    it('the card under it gets no press, click, double-click or context menu', () => {
      const { result, land, plain, onCommit, isOpen } = setup('leftClick');
      const seen = vi.fn();
      (['pointerdown', 'click', 'dblclick', 'contextmenu'] as const).forEach((type) => plain.addEventListener(type, seen));

      openOn(result, land);
      expect(isOpen()).toBe(true);
      let notPrevented = true;
      act(() => {
        notPrevented = fireEvent.pointerDown(plain, { pointerType: 'mouse', button: 0 });
        fireEvent.pointerUp(plain, { pointerType: 'mouse', button: 0 });
        fireEvent.click(plain, { button: 0 });
        // The second click of a fast double-click is part of the dismissal too.
        now += 100;
        fireEvent.pointerDown(plain, { pointerType: 'mouse', button: 0 });
        fireEvent.pointerUp(plain, { pointerType: 'mouse', button: 0 });
        fireEvent.click(plain, { button: 0 });
        fireEvent.dblClick(plain, { button: 0 });
      });
      expect(isOpen()).toBe(false);
      expect(notPrevented).toBe(false);
      expect(seen).not.toHaveBeenCalled();
      expect(onCommit).not.toHaveBeenCalled();

      // A right press on the dim does not open the card menu under it either.
      now += 1000;
      openOn(result, land);
      act(() => {
        fireEvent.pointerDown(plain, { pointerType: 'mouse', button: 2 });
        fireEvent.pointerUp(plain, { pointerType: 'mouse', button: 2 });
        fireEvent.contextMenu(plain);
      });
      expect(isOpen()).toBe(false);
      expect(seen).not.toHaveBeenCalled();

      // Once the grace period is over, with no pop-out up, a press reaches the card as normal.
      now += 1000;
      act(() => {
        fireEvent.pointerDown(plain, { pointerType: 'mouse', button: 0 });
        fireEvent.click(plain, { button: 0 });
      });
      expect(seen).toHaveBeenCalledTimes(2);
    });

    it('eats only the one follow-up press of a double-click, not a quick third click', () => {
      const { result, land, plain } = setup('leftClick');
      const clicked = vi.fn();
      plain.addEventListener('click', clicked);
      openOn(result, land);
      const tap = () => act(() => {
        fireEvent.pointerDown(plain, { pointerType: 'mouse', button: 0 });
        fireEvent.pointerUp(plain, { pointerType: 'mouse', button: 0 });
        fireEvent.click(plain, { button: 0 });
        now += 100;
      });
      tap();
      tap();
      expect(clicked).not.toHaveBeenCalled();
      tap();
      expect(clicked).toHaveBeenCalledOnce();
    });

    it('also keeps the press and click from window listeners added later (combat picking)', () => {
      const { result, land, plain, isOpen } = setup('leftClick');
      openOn(result, land);
      const combat = vi.fn();
      window.addEventListener('pointerdown', combat, true);
      window.addEventListener('click', combat, true);
      act(() => {
        fireEvent.pointerDown(plain, { pointerType: 'mouse', button: 0 });
        fireEvent.pointerUp(plain, { pointerType: 'mouse', button: 0 });
        fireEvent.click(plain, { button: 0 });
      });
      window.removeEventListener('pointerdown', combat, true);
      window.removeEventListener('click', combat, true);
      expect(isOpen()).toBe(false);
      expect(combat).not.toHaveBeenCalled();
    });

    it('a cancelled dismissing press stops eating once its grace period is over', () => {
      const { result, land, plain } = setup('leftClick');
      const clicked = vi.fn();
      plain.addEventListener('click', clicked);
      openOn(result, land);
      act(() => {
        // Pressed on the dim, then the browser took the pointer (a pan): no release and no click.
        fireEvent.pointerDown(plain, { pointerType: 'mouse', button: 0 });
        fireEvent.pointerCancel(plain, { pointerType: 'mouse' });
      });
      now += 1000;
      act(() => {
        fireEvent.click(plain, { button: 0 });
      });
      expect(clicked).toHaveBeenCalledOnce();
    });

    it('leaves a right press on the menu\'s own card its context menu', () => {
      const { result, land, isOpen } = setup('leftClick');
      const menu = vi.fn();
      land.addEventListener('contextmenu', menu);
      openOn(result, land);
      act(() => {
        fireEvent.pointerDown(land, { pointerType: 'mouse', button: 2 });
        fireEvent.pointerUp(land, { pointerType: 'mouse', button: 2 });
        fireEvent.contextMenu(land);
      });
      expect(isOpen()).toBe(false);
      expect(menu).toHaveBeenCalledOnce();
    });
  });

  it('opens the pressed card\'s menu, and only a left press on the card spends the next click', () => {
    const { result, land, plain, isOpen } = setup('leftClick');
    const click = { target: land, clientX: CENTER.x, clientY: CENTER.y };

    act(() => {
      result.current.claimCardClick(click);
    });
    // A right press on the same card closes the menu but leaves no mark behind.
    act(() => {
      fireEvent.pointerDown(land, { pointerType: 'mouse', button: 2 });
    });
    expect(isOpen()).toBe(false);
    act(() => {
      fireEvent.pointerDown(land, { pointerType: 'mouse', button: 0 });
    });
    act(() => {
      result.current.claimCardClick(click);
    });
    expect(isOpen()).toBe(true);
    act(() => result.current.controller.cancel());

    // Released over a neighbour: still the pressed card's menu.
    act(() => {
      fireEvent.pointerDown(land, { pointerType: 'mouse', button: 0 });
    });
    act(() => {
      result.current.claimCardClick({ target: plain, clientX: CENTER.x, clientY: CENTER.y });
    });
    expect(result.current.controller.session?.card).toEqual(LAND_REF);
  });

  it.each(['rightDrag', 'middleDrag', 'hover', 'off'] as const)('claims no left press and click in %s', (mode) => {
    const { result, land, isOpen } = setup(mode);
    act(() => {
      fireEvent.pointerDown(land, { pointerType: 'mouse', button: 0 });
    });
    let claimed = true;
    act(() => {
      claimed = result.current.claimCardClick({ target: land, clientX: CENTER.x, clientY: CENTER.y });
    });
    expect(claimed).toBe(false);
    expect(isOpen()).toBe(false);
  });

  it('claims no clicks in other modes', () => {
    const { result, land } = setup('rightDrag');
    expect(result.current.claimCardClick({ target: land, clientX: CENTER.x, clientY: CENTER.y })).toBe(false);
    expect(result.current.ownsCardClick({ target: land })).toBe(false);
  });
});

describe('left-click is the default', () => {
  it('starts in left-click mode, with the drag modes still selectable', () => {
    expect(DEFAULT_RADIAL_ACTIVATION_MODE).toBe('leftClick');
    const { result } = renderHook(() => useRadialGestures({ enabled: true, moreLabel: 'More' }));
    expect(result.current.mode).toBe('leftClick');
    act(() => {
      result.current.registry.register({ options: () => OPTIONS, onCommit: vi.fn() });
    });
    const card = cardElement(LAND_ID);
    expect(result.current.ownsCardClick({ target: card })).toBe(true);
    act(() => result.current.setMode('rightDrag'));
    expect(result.current.mode).toBe('rightDrag');
    expect(result.current.ownsCardClick({ target: card })).toBe(false);
  });

  it('opens the pop-out on a click and sends nothing when it is cancelled', () => {
    const { result, land, onCommit, isOpen } = setup('leftClick');
    act(() => {
      result.current.claimCardClick({ target: land, clientX: CENTER.x, clientY: CENTER.y });
    });
    expect(isOpen()).toBe(true);
    // A press outside the pop-out closes it.
    act(() => {
      fireEvent.pointerDown(document.body, { pointerType: 'mouse', button: 0 });
    });
    expect(isOpen()).toBe(false);
    expect(onCommit).not.toHaveBeenCalled();
  });

  it('acts on a click at once for a card with a single option, and opens nothing', () => {
    const onCommit = vi.fn();
    const only: RadialOption = { id: 'G', label: 'Add G', icon: 'G' };
    const hook = renderHook(() => useRadialGestures({ enabled: true, moreLabel: 'More' }));
    act(() => {
      hook.result.current.registry.register({ options: () => [only], onCommit });
    });
    const card = cardElement(LAND_ID);
    let claimed = false;
    act(() => {
      claimed = hook.result.current.claimCardClick({ target: card, clientX: CENTER.x, clientY: CENTER.y });
    });
    expect(claimed).toBe(true);
    expect(onCommit).toHaveBeenCalledExactlyOnceWith(LAND_REF, only);
    expect(hook.result.current.controller.session).toBeNull();
  });

  it('opens the menu for a lone option its source marks confirm-only, and commits nothing on the click', () => {
    const onCommit = vi.fn();
    const undo: RadialOption = { id: 'undo-mana', label: 'Undo', icon: 'u', chip: true };
    const hook = renderHook(() => useRadialGestures({ enabled: true, moreLabel: 'More' }));
    act(() => {
      hook.result.current.registry.register({
        options: () => [undo],
        onCommit,
        confirmOption: (option) => option.id === 'undo-mana',
      });
    });
    const card = cardElement(LAND_ID);
    let claimed = false;
    act(() => {
      claimed = hook.result.current.claimCardClick({ target: card, clientX: CENTER.x, clientY: CENTER.y });
    });
    expect(claimed).toBe(true);
    expect(onCommit).not.toHaveBeenCalled();
    expect(hook.result.current.controller.session?.options).toEqual([undo]);
  });

  it('claims the click but sends nothing for a single disabled option', () => {
    const onCommit = vi.fn();
    const hook = renderHook(() => useRadialGestures({ enabled: true, moreLabel: 'More' }));
    act(() => {
      hook.result.current.registry.register({
        options: () => [{ id: 'G', label: 'Add G', icon: 'G', disabled: true }],
        onCommit,
      });
    });
    const card = cardElement(LAND_ID);
    let claimed = false;
    act(() => {
      claimed = hook.result.current.claimCardClick({ target: card, clientX: CENTER.x, clientY: CENTER.y });
    });
    expect(claimed).toBe(true);
    expect(onCommit).not.toHaveBeenCalled();
    expect(hook.result.current.controller.session).toBeNull();
  });
});

describe('play area bounds', () => {
  it('lays the pop-out out inside the bounds it is given', () => {
    const { result, land } = setup('leftClick', { getBounds: () => ({ left: 0, top: 0, width: 520, height: 800 }) });
    act(() => {
      result.current.claimCardClick({ target: land, clientX: CENTER.x, clientY: CENTER.y });
    });
    const session = result.current.controller.session;
    for (const option of session?.layout.options ?? []) {
      expect(option.x + DEFAULT_RADIAL_SIZING.orbRadius).toBeLessThanOrEqual(520);
    }
  });
});

describe('hover', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  const hover = (target: Element, x: number, y: number) => act(() => {
    fireEvent.pointerMove(target, { pointerType: 'mouse', buttons: 0, clientX: x, clientY: y });
  });

  it('opens after the pointer rests on a card, stays while it is on the card or pop-out, closes when it leaves', () => {
    const { result, land, plain, isOpen } = setup('hover');

    hover(plain, CENTER.x, CENTER.y);
    act(() => {
      vi.advanceTimersByTime(RADIAL_HOVER_DWELL_MS + 10);
    });
    expect(isOpen()).toBe(false);

    hover(land, CENTER.x, CENTER.y);
    act(() => {
      vi.advanceTimersByTime(RADIAL_HOVER_DWELL_MS - 50);
    });
    expect(isOpen()).toBe(false);
    act(() => {
      vi.advanceTimersByTime(60);
    });
    expect(isOpen()).toBe(true);
    // It never takes focus from, say, the chat input.
    expect(result.current.controller.session?.takeFocus).toBe(false);

    hover(document.body, ORB.x, ORB.y);
    expect(result.current.controller.session?.highlighted).toBe(0);
    hover(document.body, CENTER.x + 600, CENTER.y + 400);
    expect(isOpen()).toBe(false);
  });

  it('does not reopen on the same card until the pointer has left it', () => {
    const { land, isOpen } = setup('hover');

    hover(land, CENTER.x, CENTER.y);
    act(() => {
      vi.advanceTimersByTime(RADIAL_HOVER_DWELL_MS + 10);
    });
    act(() => {
      fireEvent.keyDown(window, { key: 'Escape' });
    });
    expect(isOpen()).toBe(false);
    hover(land, CENTER.x + 10, CENTER.y);
    act(() => {
      vi.advanceTimersByTime(RADIAL_HOVER_DWELL_MS + 10);
    });
    expect(isOpen()).toBe(false);

    hover(document.body, 5, 5);
    hover(land, CENTER.x, CENTER.y);
    act(() => {
      vi.advanceTimersByTime(RADIAL_HOVER_DWELL_MS + 10);
    });
    expect(isOpen()).toBe(true);
  });
});

describe('touch (every mode but off)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  const finger = { pointerType: 'touch', isPrimary: true, pointerId: 7 };
  const down = (target: Element) => act(() => {
    fireEvent.pointerDown(target, { ...finger, clientX: CENTER.x, clientY: CENTER.y });
  });
  const hold = () => act(() => {
    vi.advanceTimersByTime(LONG_PRESS_MS + 10);
  });

  it.each(['rightDrag', 'leftClick', 'middleDrag', 'hover'] as const)(
    'in %s, a long press and drag opens the menu and the lift commits',
    (mode) => {
      const { result, land, onCommit, cancelPointerPresses, isOpen } = setup(mode);

      down(land);
      expect(result.current.ownsTouchPress(new PointerEvent('pointerdown', { pointerId: 7 }))).toBe(true);
      hold();
      expect(isOpen()).toBe(true);
      // The press can no longer become a card drag.
      expect(cancelPointerPresses).toHaveBeenCalledTimes(1);
      act(() => {
        fireEvent.pointerMove(document.body, { ...finger, clientX: ORB.x, clientY: ORB.y });
      });
      act(() => {
        fireEvent.pointerUp(document.body, { ...finger, clientX: ORB.x, clientY: ORB.y });
      });
      expect(onCommit).toHaveBeenCalledExactlyOnceWith(LAND_REF, OPTIONS[0]);
    },
  );

  it('keeps the context menu for a long press that never moves', () => {
    const { land, onCommit, isOpen } = setup();
    const menu = vi.fn();
    land.addEventListener('contextmenu', menu);

    down(land);
    hold();
    act(() => {
      fireEvent.pointerUp(land, { ...finger, clientX: CENTER.x, clientY: CENTER.y });
    });

    expect(isOpen()).toBe(false);
    expect(onCommit).not.toHaveBeenCalled();
    expect(menu).toHaveBeenCalledTimes(1);
  });

  it('leaves a finger that moves before the hold to the card drag or scroll', () => {
    const { result, land, cancelPointerPresses, isOpen } = setup();

    down(land);
    act(() => {
      fireEvent.pointerMove(land, { ...finger, clientX: CENTER.x + 30, clientY: CENTER.y });
    });
    hold();
    expect(isOpen()).toBe(false);
    expect(cancelPointerPresses).not.toHaveBeenCalled();
    expect(result.current.ownsTouchPress(new PointerEvent('pointerdown', { pointerId: 7 }))).toBe(false);
  });

  it('ignores a finger on a card without options', () => {
    const { result, plain } = setup();
    down(plain);
    expect(result.current.ownsTouchPress(new PointerEvent('pointerdown', { pointerId: 7 }))).toBe(false);
  });
});

describe('gating', () => {
  it('opens nothing while a target pick is pending, or on a read-only board', () => {
    const blocked = setup('rightDrag', { isBlocked: () => true });
    expect(press(blocked.result, 2, blocked.land)).toBe(false);
    blocked.unmount();
    added.splice(0).forEach((el) => el.remove());

    const readOnly = setup('leftClick', { enabled: false });
    expect(readOnly.result.current.claimCardClick({ target: readOnly.land, clientX: 1, clientY: 1 })).toBe(false);
  });

  it('switching mode live closes an open menu and applies at once', () => {
    const { result, land, isOpen } = setup('leftClick');

    act(() => {
      result.current.claimCardClick({ target: land, clientX: CENTER.x, clientY: CENTER.y });
    });
    expect(isOpen()).toBe(true);
    act(() => result.current.setMode('rightDrag'));
    expect(isOpen()).toBe(false);
    expect(press(result, 2, land)).toBe(true);
  });
});

describe('follow-up steps', () => {
  const NEXT: RadialStep = {
    caption: 'Mana 2 of 2',
    options: [
      { id: 'R', label: 'Second R', icon: 'R' },
      { id: 'G', label: 'Second G', icon: 'G' },
    ],
  };

  /** A source whose first pick (W) asks one more question; the second step's picks are the last answer. */
  function steppedSetup(mode: RadialActivationMode) {
    const send = vi.fn();
    const onCommit = vi.fn((_card: RadialCardRef, option: RadialOption) => {
      if (option.id === 'W') {
        return NEXT;
      }
      send(option.id);
      return undefined;
    });
    const hook = renderHook(() => useRadialGestures({ enabled: true, moreLabel: 'More' }));
    act(() => {
      hook.result.current.registry.register({ options: (card) => (card.cardId === LAND_ID ? OPTIONS : null), onCommit });
      hook.result.current.setMode(mode);
    });
    const land = cardElement(LAND_ID);
    const session = () => hook.result.current.controller.session;
    return { ...hook, onCommit, send, land, session };
  }

  it('keeps a left-click pop-out open on the next step, and asks nothing of the server until the last', () => {
    const { result, land, send, session } = steppedSetup('leftClick');
    act(() => {
      result.current.claimCardClick({ target: land, clientX: CENTER.x, clientY: CENTER.y });
    });
    act(() => result.current.controller.highlight(0));
    act(() => result.current.controller.commit());
    expect(send).not.toHaveBeenCalled();
    expect(session()?.options.map((o) => o.id)).toEqual(['R', 'G']);
    expect(session()?.caption).toBe('Mana 2 of 2');
    expect(session()?.history).toHaveLength(1);

    act(() => result.current.controller.back());
    expect(session()?.options.map((o) => o.id)).toEqual(['W', 'U', 'B']);

    act(() => result.current.controller.highlight(0));
    act(() => result.current.controller.commit());
    act(() => result.current.controller.highlight(1));
    act(() => result.current.controller.commit());
    expect(send).toHaveBeenCalledExactlyOnceWith('G');
    expect(session()).toBeNull();
  });

  it('sends nothing when a press outside cancels a pop-out that is on its second step', () => {
    const { result, land, send, onCommit, session } = steppedSetup('leftClick');
    act(() => {
      result.current.claimCardClick({ target: land, clientX: CENTER.x, clientY: CENTER.y });
    });
    act(() => result.current.controller.highlight(0));
    act(() => result.current.controller.commit());
    expect(session()).not.toBeNull();
    act(() => {
      fireEvent.pointerDown(document.body, { pointerType: 'mouse', button: 0 });
    });
    expect(session()).toBeNull();
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(send).not.toHaveBeenCalled();
  });

  it('does not close a pop-out on a press on its Back button', () => {
    const { result, land, session } = steppedSetup('leftClick');
    act(() => {
      result.current.claimCardClick({ target: land, clientX: CENTER.x, clientY: CENTER.y });
    });
    act(() => result.current.controller.highlight(0));
    act(() => result.current.controller.commit());
    const ring = document.createElement('div');
    ring.setAttribute('data-radial-menu', '');
    const backButton = document.createElement('button');
    ring.appendChild(backButton);
    document.body.appendChild(ring);
    act(() => {
      fireEvent.pointerDown(backButton, { pointerType: 'mouse', button: 0 });
    });
    expect(session()).not.toBeNull();
    ring.remove();
  });

  it('turns a right-drag release that asks more into a click menu: it stays open and a press outside closes it', () => {
    const { result, land, send, session } = steppedSetup('rightDrag');
    expect(press(result, 2, land)).toBe(true);
    moveMouse(ORB.x, ORB.y);
    releaseMouse(2, ORB.x, ORB.y);
    expect(session()?.options.map((o) => o.id)).toEqual(['R', 'G']);
    expect(send).not.toHaveBeenCalled();
    act(() => {
      fireEvent.pointerDown(document.body, { pointerType: 'mouse', button: 0 });
    });
    expect(session()).toBeNull();
    expect(send).not.toHaveBeenCalled();
  });

  it('opens the pop-out on the step a single option asks, instead of acting on the click', () => {
    const only: RadialOption = { id: 'X', label: 'Add X', icon: 'X' };
    const onCommit = vi.fn((_card: RadialCardRef, option: RadialOption) => (option.id === 'X' ? NEXT : undefined));
    const hook = renderHook(() => useRadialGestures({ enabled: true, moreLabel: 'More' }));
    act(() => {
      hook.result.current.registry.register({ options: () => [only], onCommit });
    });
    const card = cardElement(LAND_ID);
    act(() => {
      hook.result.current.claimCardClick({ target: card, clientX: CENTER.x, clientY: CENTER.y });
    });
    const { session } = hook.result.current.controller;
    expect(session?.options.map((o) => o.id)).toEqual(['R', 'G']);
    expect(session?.caption).toBe('Mana 2 of 2');
    expect(session?.history).toHaveLength(0);
    // The pick that asked more is not asked again.
    expect(onCommit).toHaveBeenCalledOnce();
  });

  it('offers a source\'s first-step caption with its options', () => {
    const hook = renderHook(() => useRadialGestures({ enabled: true, moreLabel: 'More' }));
    act(() => {
      hook.result.current.registry.register({ options: () => ({ options: OPTIONS, caption: 'Mana 1 of 2' }), onCommit: vi.fn() });
    });
    const card = cardElement(LAND_ID);
    act(() => {
      hook.result.current.claimCardClick({ target: card, clientX: CENTER.x, clientY: CENTER.y });
    });
    expect(hook.result.current.controller.session?.caption).toBe('Mana 1 of 2');
    expect(hook.result.current.controller.session?.options).toHaveLength(3);
  });
});
