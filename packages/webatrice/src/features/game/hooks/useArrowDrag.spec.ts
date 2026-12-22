import { act, fireEvent, renderHook } from '@testing-library/react';
import { ZoneName } from '@autotrice/sockatrice';
import { ArrowColor, rgbaToCss } from '@app/types';

import { createCardRegistry } from '../utils/CardRegistry/CardRegistryContext';
import { arrowCardAt, arrowTargetAt, useArrowDrag } from './useArrowDrag';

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
    const { result } = renderHook(() => useArrowDrag({ containerRef, cardRegistry: createCardRegistry(), onDrop }));
    return { result, onDrop };
  }

  function press(source: HTMLElement, result: ReturnType<typeof setup>['result']) {
    act(() => {
      result.current.handleBoardMouseDown(mouseDown(2, source));
    });
  }

  function cardMenus(card: HTMLElement): MouseEvent[] {
    const menus: MouseEvent[] = [];
    card.addEventListener('contextmenu', (e) => menus.push(e as MouseEvent));
    return menus;
  }

  it('hands a drag released over a target to onDrop, coloured by the modifier held as the drag started', () => {
    const { result, onDrop } = setup();
    const source = cardElement(1, ZoneName.TABLE, 10);
    const target = cardElement(2, ZoneName.TABLE, 20);
    Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => target });

    press(source, result);
    expect(result.current.sourceKey).not.toBeNull();
    fireEvent.mouseMove(window, { clientX: 40, clientY: 40, altKey: true });
    expect(result.current.targetKey).not.toBeNull();
    expect(result.current.preview?.color).toBe(rgbaToCss(ArrowColor.BLUE));
    fireEvent.mouseMove(window, { clientX: 45, clientY: 45, ctrlKey: true });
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
    fireEvent.mouseMove(window, { clientX: 40, clientY: 40, ctrlKey: true });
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
    fireEvent.mouseMove(window, { clientX: 40, clientY: 40 });
    fireEvent.mouseUp(window, { button: 2, clientX: 40, clientY: 40 });
    window.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));

    expect(onDrop).toHaveBeenLastCalledWith(
      { playerId: 1, zone: ZoneName.TABLE, cardId: 10 },
      { kind: 'card', playerId: 2, zone: ZoneName.TABLE, cardId: 20 },
      ArrowColor.RED,
      { ctrlKey: false, altKey: false, shiftKey: false },
    );
  });

  it('leaves a press that never moves to the native context menu (Windows order)', () => {
    const { result, onDrop } = setup();
    const source = cardElement(1, ZoneName.TABLE, 10);
    const menus = cardMenus(source);

    press(source, result);
    fireEvent.mouseUp(window, { button: 2, clientX: 11, clientY: 11 });

    expect(onDrop).not.toHaveBeenCalled();
    // Windows raises contextmenu after release; nothing to reopen synthetically.
    expect(menus).toHaveLength(0);
    const menu = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    source.dispatchEvent(menu);
    expect(menu.defaultPrevented).toBe(false);
    expect(menus).toHaveLength(1);
  });

  it('swallows the press-time context menu and reopens it at release (Linux order)', () => {
    const { result, onDrop } = setup();
    const source = cardElement(1, ZoneName.TABLE, 10);
    const menus = cardMenus(source);

    press(source, result);
    const pressMenu = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    source.dispatchEvent(pressMenu);

    expect(pressMenu.defaultPrevented).toBe(true);
    expect(menus).toHaveLength(0);

    fireEvent.mouseUp(window, { button: 2, clientX: 12, clientY: 12 });

    expect(onDrop).not.toHaveBeenCalled();
    expect(menus).toHaveLength(1);
    expect(menus[0].defaultPrevented).toBe(false);
    expect(menus[0].button).toBe(2);
    expect(menus[0].clientX).toBe(12);
    expect(menus[0].clientY).toBe(12);
  });

  it('drops a drag after a press-time context menu without leaving a swallow behind (Linux order)', () => {
    const { result, onDrop } = setup();
    const source = cardElement(1, ZoneName.TABLE, 10);
    const target = cardElement(2, ZoneName.TABLE, 20);
    Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => target });

    press(source, result);
    const pressMenu = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    source.dispatchEvent(pressMenu);
    expect(pressMenu.defaultPrevented).toBe(true);

    fireEvent.mouseMove(window, { clientX: 40, clientY: 40 });
    fireEvent.mouseUp(window, { button: 2, clientX: 40, clientY: 40 });

    expect(onDrop).toHaveBeenCalledTimes(1);
    const later = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    window.dispatchEvent(later);
    expect(later.defaultPrevented).toBe(false);
  });

  it('swallows the post-release context menu after a drag (Windows order)', () => {
    const { result, onDrop } = setup();
    const source = cardElement(1, ZoneName.TABLE, 10);
    const target = cardElement(2, ZoneName.TABLE, 20);
    Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => target });

    press(source, result);
    fireEvent.mouseMove(window, { clientX: 40, clientY: 40 });
    fireEvent.mouseUp(window, { button: 2, clientX: 40, clientY: 40 });

    expect(onDrop).toHaveBeenCalledTimes(1);
    const postRelease = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    window.dispatchEvent(postRelease);
    expect(postRelease.defaultPrevented).toBe(true);
  });

  it('cancels the press on Escape without reopening the menu', () => {
    const { result, onDrop } = setup();
    const source = cardElement(1, ZoneName.TABLE, 10);
    const menus = cardMenus(source);

    press(source, result);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(result.current.sourceKey).toBeNull();

    const menu = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    source.dispatchEvent(menu);
    expect(menu.defaultPrevented).toBe(false);

    fireEvent.mouseUp(window, { button: 2, clientX: 12, clientY: 12 });
    expect(menus).toHaveLength(1);
    expect(onDrop).not.toHaveBeenCalled();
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
    expect(onDrop).not.toHaveBeenCalled();
  });
});
