import { act, fireEvent, renderHook } from '@testing-library/react';
import { ZoneName } from '@autotrice/sockatrice';
import { ArrowColor, rgbaToCss } from '@app/types';

import { createCardRegistry } from '../utils/CardRegistry/CardRegistryContext';
import { arrowCardAt, arrowTargetAt, useArrowDrag, useArrowDragView } from './useArrowDrag';

const added: HTMLElement[] = [];

function addElement(attrs: Record<string, string>, parent: HTMLElement = document.body): HTMLElement {
  const el = document.createElement('div');
  for (const [key, value] of Object.entries(attrs)) {
    el.setAttribute(key, value);
  }
  parent.appendChild(el);
  added.push(el);
  return el;
}

const cardElement = (playerId: number, zone: string, cardId: number) =>
  addElement({ 'data-card-id': String(cardId), 'data-card-owner': String(playerId), 'data-card-zone': zone });

afterEach(() => {
  // Ends any contextmenu guard a finished press left in its grace period.
  window.dispatchEvent(new Event('pointerdown'));
  added.splice(0).forEach((el) => el.remove());
  delete (document as { elementFromPoint?: unknown }).elementFromPoint;
});

describe('arrow hit-testing', () => {
  it.each([ZoneName.HAND, ZoneName.DECK, ZoneName.SIDEBOARD])('rejects %s destinations while retaining their card identity', (zone) => {
    const card = cardElement(1, zone, 30);
    expect(arrowCardAt(card)).toEqual({ playerId: 1, zone, cardId: 30 });
    expect(arrowTargetAt(card)).toBeNull();
  });

  it.each([ZoneName.TABLE, ZoneName.STACK, ZoneName.GRAVE, ZoneName.EXILE])('accepts public %s destinations', (zone) => {
    expect(arrowTargetAt(cardElement(1, zone, 30))).toEqual({ kind: 'card', playerId: 1, zone, cardId: 30 });
  });

  it('reads a card from the closest element carrying its owner, zone and id', () => {
    const card = cardElement(2, ZoneName.STACK, 21);
    const inner = addElement({}, card);
    expect(arrowCardAt(inner)).toEqual({ playerId: 2, zone: ZoneName.STACK, cardId: 21 });
    expect(arrowTargetAt(inner)).toEqual({ kind: 'card', playerId: 2, zone: ZoneName.STACK, cardId: 21 });
  });

  it('falls back to a player\'s life total, and to nothing', () => {
    const life = addElement({ 'data-arrow-target-kind': 'player', 'data-arrow-target-player-id': '3' });
    const revealedCard = addElement({ 'data-card-id': '30' }, life);
    expect(arrowTargetAt(revealedCard)).toEqual({ kind: 'player', playerId: 3 });
    expect(arrowTargetAt(document.body)).toBeNull();
    expect(arrowTargetAt(null)).toBeNull();
    expect(arrowCardAt(life)).toBeNull();
  });
});

const mouseDown = (button: number, target: Element) =>
  ({ button, target, clientX: 10, clientY: 10 }) as unknown as React.MouseEvent<HTMLDivElement>;

describe('useArrowDrag', () => {
  function setup() {
    const onDrop = vi.fn();
    const containerRef = { current: addElement({}) as HTMLDivElement };
    const cardRegistry = createCardRegistry();
    const { result, unmount } = renderHook(() => {
      const drag = useArrowDrag({ containerRef, cardRegistry, onDrop });
      const view = useArrowDragView(drag.view);
      return { ...drag, targetKey: view?.targetKey ?? null, preview: view?.preview ?? null };
    });
    return { result, onDrop, unmount };
  }

  function press(source: HTMLElement, result: ReturnType<typeof setup>['result']) {
    act(() => {
      result.current.handleBoardMouseDown(mouseDown(2, source));
    });
  }

  it('hands a drag released over a target to onDrop, coloured by the modifier held as the drag started', () => {
    const { result, onDrop } = setup();
    const source = cardElement(1, ZoneName.TABLE, 10);
    const target = cardElement(2, ZoneName.TABLE, 20);
    Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => target });

    press(source, result);
    expect(result.current.sourceKey).not.toBeNull();
    fireEvent.mouseMove(window, { buttons: 2, clientX: 40, clientY: 40, altKey: true });
    expect(result.current.targetKey).not.toBeNull();
    expect(result.current.preview?.color).toBe(rgbaToCss(ArrowColor.BLUE));
    fireEvent.mouseMove(window, { buttons: 2, clientX: 45, clientY: 45, ctrlKey: true });
    expect(result.current.preview?.color).toBe(rgbaToCss(ArrowColor.BLUE));
    fireEvent.mouseUp(window, { button: 2, clientX: 45, clientY: 45, ctrlKey: true });

    expect(onDrop).toHaveBeenCalledExactlyOnceWith(
      { playerId: 1, zone: ZoneName.TABLE, cardId: 10 },
      { kind: 'card', playerId: 2, zone: ZoneName.TABLE, cardId: 20 },
      ArrowColor.BLUE,
      { ctrlKey: false, altKey: true, shiftKey: false },
    );
    expect(result.current.sourceKey).toBeNull();
    const menu = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    window.dispatchEvent(menu);
    expect(menu.defaultPrevented).toBe(true);
  });

  it('passes the modifiers held during the drag to onDrop', () => {
    const { result, onDrop } = setup();
    const source = cardElement(1, ZoneName.TABLE, 10);
    const target = cardElement(2, ZoneName.TABLE, 20);
    Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => target });

    press(source, result);
    fireEvent.mouseMove(window, { buttons: 2, clientX: 40, clientY: 40, ctrlKey: true });
    fireEvent.mouseUp(window, { button: 2, clientX: 40, clientY: 40, ctrlKey: true });
    window.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));

    expect(onDrop).toHaveBeenLastCalledWith(
      { playerId: 1, zone: ZoneName.TABLE, cardId: 10 },
      { kind: 'card', playerId: 2, zone: ZoneName.TABLE, cardId: 20 },
      ArrowColor.YELLOW,
      { ctrlKey: true, altKey: false, shiftKey: false },
    );

    onDrop.mockClear();
    press(source, result);
    fireEvent.mouseMove(window, { buttons: 2, clientX: 40, clientY: 40 });
    fireEvent.mouseUp(window, { button: 2, clientX: 40, clientY: 40 });
    window.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));

    expect(onDrop).toHaveBeenLastCalledWith(
      { playerId: 1, zone: ZoneName.TABLE, cardId: 10 },
      { kind: 'card', playerId: 2, zone: ZoneName.TABLE, cardId: 20 },
      ArrowColor.RED,
      { ctrlKey: false, altKey: false, shiftKey: false },
    );
  });

  function browserMenu(at: EventTarget = window) {
    const menu = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    at.dispatchEvent(menu);
    return menu;
  }

  function menuOpenings(el: Element) {
    const opened: MouseEvent[] = [];
    el.addEventListener('contextmenu', (e) => opened.push(e as MouseEvent));
    return opened;
  }

  it('opens the card menu once, on release, for a still right-click with the menu raised at the press (Linux, macOS)', () => {
    vi.useFakeTimers();
    try {
      const { result, onDrop } = setup();
      const source = cardElement(1, ZoneName.TABLE, 10);
      const opened = menuOpenings(source);
      Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => source });

      press(source, result);
      expect(browserMenu(source).defaultPrevented).toBe(true);
      expect(opened).toHaveLength(0);
      fireEvent.mouseUp(window, { button: 2, clientX: 11, clientY: 11 });

      expect(onDrop).not.toHaveBeenCalled();
      expect(opened).toHaveLength(1);
      expect(opened[0]).toMatchObject({ button: 2, clientX: 11, clientY: 11 });
      expect(browserMenu(source).defaultPrevented).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('opens the card menu once for a still right-click with the menu raised after the release (Windows)', () => {
    vi.useFakeTimers();
    try {
      const { result } = setup();
      const source = cardElement(1, ZoneName.TABLE, 10);
      const opened = menuOpenings(source);

      press(source, result);
      fireEvent.mouseUp(window, { button: 2, clientX: 10, clientY: 10 });
      expect(opened).toHaveLength(1);
      expect(browserMenu(source).defaultPrevented).toBe(true);
      expect(opened).toHaveLength(1);
      vi.advanceTimersByTime(400);
      expect(browserMenu().defaultPrevented).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('draws the arrow of a right-drag whose menu was raised at the press (Linux, macOS), opening no menu (#725)', () => {
    const { result, onDrop } = setup();
    const source = cardElement(1, ZoneName.TABLE, 10);
    const target = cardElement(2, ZoneName.TABLE, 20);
    const opened = menuOpenings(source);
    Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => target });

    press(source, result);
    expect(browserMenu(source).defaultPrevented).toBe(true);
    fireEvent.mouseMove(window, { buttons: 2, clientX: 40, clientY: 40 });
    fireEvent.mouseUp(window, { button: 2, clientX: 40, clientY: 40 });

    expect(onDrop).toHaveBeenCalledExactlyOnceWith(
      { playerId: 1, zone: ZoneName.TABLE, cardId: 10 },
      { kind: 'card', playerId: 2, zone: ZoneName.TABLE, cardId: 20 },
      ArrowColor.RED,
      { ctrlKey: false, altKey: false, shiftKey: false },
    );
    expect(opened).toHaveLength(0);
    // The press's menu was the only one; the player's next one is not eaten.
    expect(browserMenu(source).defaultPrevented).toBe(false);
  });

  it('opens the menu on the card\'s current element when a re-render replaced the pressed one', () => {
    const { result } = setup();
    const source = cardElement(1, ZoneName.TABLE, 10);
    const inner = addElement({}, source);
    const opened = menuOpenings(source);

    press(inner, result);
    inner.remove();
    fireEvent.mouseUp(window, { button: 2, clientX: 10, clientY: 10 });
    expect(opened).toHaveLength(1);
  });

  it('opens no menu for a still press whose card left the page before the release', () => {
    const { result } = setup();
    const source = cardElement(1, ZoneName.TABLE, 10);
    const opened = menuOpenings(source);

    press(source, result);
    source.remove();
    fireEvent.mouseUp(window, { button: 2, clientX: 10, clientY: 10 });
    expect(opened).toHaveLength(0);
  });

  it('treats a drag that comes back to its start as a drag, not a right-click: no menu', () => {
    const { result } = setup();
    const source = cardElement(1, ZoneName.TABLE, 10);
    const opened = menuOpenings(source);
    Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => source });

    press(source, result);
    fireEvent.mouseMove(window, { buttons: 2, clientX: 40, clientY: 40 });
    fireEvent.mouseMove(window, { buttons: 2, clientX: 10, clientY: 10 });
    fireEvent.mouseUp(window, { button: 2, clientX: 10, clientY: 10 });
    expect(opened).toHaveLength(0);
    expect(browserMenu(source).defaultPrevented).toBe(true);
  });

  it('keeps eating the browser menu after Escape until the release, then stops (no menu on a cancelled press)', () => {
    vi.useFakeTimers();
    try {
      const { result, onDrop } = setup();
      const source = cardElement(1, ZoneName.TABLE, 10);
      const opened = menuOpenings(source);
      press(source, result);
      fireEvent.keyDown(window, { key: 'Escape' });
      expect(result.current.sourceKey).toBeNull();
      expect(browserMenu(source).defaultPrevented).toBe(true);
      fireEvent.mouseUp(window, { button: 2, clientX: 10, clientY: 10 });
      expect(browserMenu(source).defaultPrevented).toBe(true);
      expect(opened).toHaveLength(0);
      vi.advanceTimersByTime(400);
      expect(browserMenu().defaultPrevented).toBe(false);
      expect(onDrop).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    ['a move with the right button up', () => fireEvent.mouseMove(window, { buttons: 0, clientX: 40, clientY: 40 })],
    ['the window losing focus', () => fireEvent.blur(window)],
  ])('abandons a press whose release was lost, seen by %s: no arrow, no menu, no guard left', (_label, lose) => {
    const { result, onDrop } = setup();
    const source = cardElement(1, ZoneName.TABLE, 10);
    const target = cardElement(2, ZoneName.TABLE, 20);
    const opened = menuOpenings(source);
    Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => target });

    press(source, result);
    act(() => {
      lose();
    });
    expect(result.current.sourceKey).toBeNull();
    expect(browserMenu().defaultPrevented).toBe(false);
    fireEvent.mouseUp(window, { button: 2, clientX: 40, clientY: 40 });
    expect(onDrop).not.toHaveBeenCalled();
    expect(opened).toHaveLength(0);
  });

  it('drops the post-Escape guard on unmount, on a blur, and on the next card press', () => {
    const first = setup();
    press(cardElement(1, ZoneName.TABLE, 10), first.result);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(browserMenu().defaultPrevented).toBe(true);
    first.unmount();
    expect(browserMenu().defaultPrevented).toBe(false);

    const second = setup();
    press(cardElement(1, ZoneName.TABLE, 11), second.result);
    fireEvent.keyDown(window, { key: 'Escape' });
    fireEvent.blur(window);
    expect(browserMenu().defaultPrevented).toBe(false);

    const source = cardElement(1, ZoneName.TABLE, 12);
    const opened = menuOpenings(source);
    press(source, second.result);
    fireEvent.keyDown(window, { key: 'Escape' });
    press(source, second.result);
    fireEvent.mouseUp(window, { button: 2, clientX: 10, clientY: 10 });
    expect(opened).toHaveLength(1);
  });

  it.each([
    ['a move with no button down', () => fireEvent.mouseMove(window, { buttons: 0 })],
    ['a new press off any card', () => window.dispatchEvent(new Event('pointerdown'))],
  ])('drops the post-Escape guard when the release was lost, seen by %s', (_label, lose) => {
    const { result } = setup();
    press(cardElement(1, ZoneName.TABLE, 10), result);
    fireEvent.keyDown(window, { key: 'Escape' });
    fireEvent.mouseMove(window, { buttons: 2 });
    expect(browserMenu().defaultPrevented).toBe(true);
    lose();
    expect(browserMenu().defaultPrevented).toBe(false);
  });

  it('opens the menu for a macOS Control-click in Firefox (button 2, buttons 1) that jitters before the release', () => {
    const { result } = setup();
    const source = cardElement(1, ZoneName.TABLE, 10);
    const opened = menuOpenings(source);
    press(source, result);
    fireEvent.mouseMove(window, { buttons: 1, clientX: 11, clientY: 10 });
    expect(result.current.sourceKey).not.toBeNull();
    fireEvent.mouseUp(window, { button: 2, clientX: 11, clientY: 10 });
    expect(opened).toHaveLength(1);
  });

  it('stops eating the browser menu when the hook unmounts mid-press', () => {
    const { result, unmount } = setup();
    press(cardElement(1, ZoneName.TABLE, 11), result);
    expect(browserMenu().defaultPrevented).toBe(true);
    unmount();
    expect(browserMenu().defaultPrevented).toBe(false);
  });

  it('ignores a left press, a press off any card, and is cancelled by Escape', () => {
    const { result, onDrop } = setup();
    act(() => {
      result.current.handleBoardMouseDown(mouseDown(0, cardElement(1, ZoneName.TABLE, 10)));
    });
    press(document.body, result);
    expect(result.current.sourceKey).toBeNull();

    press(cardElement(1, ZoneName.TABLE, 11), result);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(result.current.sourceKey).toBeNull();
    fireEvent.mouseUp(window, { button: 2, clientX: 10, clientY: 10 });
    expect(onDrop).not.toHaveBeenCalled();
  });
});
