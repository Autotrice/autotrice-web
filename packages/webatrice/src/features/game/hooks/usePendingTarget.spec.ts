import { act, fireEvent } from '@testing-library/react';
import { ZoneName } from '@autotrice/sockatrice';
import { games, Phase } from '@autotrice/data';
import { makeCard } from '@autotrice/data/testing';
import { ArrowColor } from '@app/types';

import { renderSeatHook } from '../__test-utils__/seatFixtures';
import { createCardRegistry, makeCardKey } from '../utils/CardRegistry/CardRegistryContext';
import { useArrowDrag } from './useArrowDrag';
import { useGameSelection } from './useGameSelection';
import { usePendingTarget, type PendingTargetSource } from './usePendingTarget';
import type { ValidTargets } from './useValidTargets';

vi.mock('../../../hooks/useSettings');

vi.mock('../../../services/dexie/DexieDTOs/CardDTO', () => ({
  CardDTO: { get: vi.fn(async () => ({ tablerow: { value: '1' } })) },
}));

const BOLT: PendingTargetSource = { playerId: 1, zone: ZoneName.TABLE, cardId: 10, name: 'Bolt' };

const added: HTMLElement[] = [];

function addElement(attrs: Record<string, string>): HTMLElement {
  const el = document.createElement('div');
  added.push(el);
  for (const [key, value] of Object.entries(attrs)) {
    el.setAttribute(key, value);
  }
  document.body.appendChild(el);
  return el;
}

const cardElement = (playerId: number, zone: string, cardId: number) =>
  addElement({ 'data-card-id': String(cardId), 'data-card-owner': String(playerId), 'data-card-zone': zone });

function renderPicker() {
  const utils = renderSeatHook(() => usePendingTarget(1), {
    localPlayerId: 1,
    seats: [{ playerId: 1, hand: [makeCard({ id: 30, name: 'Shock' })] }, { playerId: 2 }],
  });
  const picker = () => utils.result();
  return { ...utils, picker };
}

/** The server's valid-targets snapshot a spell's targeting pick carries; a free-form pick has none. */
const spellTargets = (min: number, max: number, keys: { cards?: string[]; players?: string[] } = {}): ValidTargets => ({
  cardKeys: new Set(keys.cards ?? []),
  unknownCardKeys: new Set(),
  playerKeys: new Set(keys.players ?? []),
  wardCostsByCardKey: new Map(),
  minTargets: min,
  maxTargets: max,
  promptText: '',
  targetZones: [ZoneName.TABLE],
  allowDuplicateTargets: false,
});

const arrow = (startCardId: number, target: object, startZone: string = ZoneName.TABLE) =>
  [1, { startPlayerId: 1, startZone, startCardId, ...target, arrowColor: ArrowColor.RED, deleteInPhase: Phase.FirstMain }];

afterEach(() => {
  added.splice(0).forEach((el) => el.remove());
});

describe('usePendingTarget', () => {
  it('draws a red arrow to the next card clicked, in that card\'s zone', () => {
    const { picker, game } = renderPicker();
    const target = cardElement(2, ZoneName.STACK, 21);
    act(() => picker().startArrow(BOLT));

    fireEvent.click(target);

    expect(vi.mocked(game.createArrow).mock.calls).toEqual([
      arrow(10, { targetPlayerId: 2, targetZone: ZoneName.STACK, targetCardId: 21 }),
    ]);
    expect(picker().pending).toBeNull();
  });

  it('sends one arrow per pick and clears only at the maximum', () => {
    const { picker, game } = renderPicker();
    const a = cardElement(2, ZoneName.TABLE, 21);
    const b = cardElement(2, ZoneName.TABLE, 22);
    const c = cardElement(2, ZoneName.TABLE, 23);
    act(() => picker().startArrow(BOLT, undefined, { min: 2, max: 3 }));

    fireEvent.click(a);
    expect(picker().pending).toMatchObject({ kind: 'arrow', min: 2, max: 3, picked: 1 });
    fireEvent.click(b);
    expect(picker().pending).toMatchObject({ kind: 'arrow', picked: 2 });
    fireEvent.click(c);
    expect(picker().pending).toBeNull();

    expect(vi.mocked(game.createArrow).mock.calls).toEqual([
      arrow(10, { targetPlayerId: 2, targetZone: ZoneName.TABLE, targetCardId: 21 }),
      arrow(10, { targetPlayerId: 2, targetZone: ZoneName.TABLE, targetCardId: 22 }),
      arrow(10, { targetPlayerId: 2, targetZone: ZoneName.TABLE, targetCardId: 23 }),
    ]);
  });

  it('finishes only once the minimum is picked', () => {
    const { picker, game } = renderPicker();
    act(() => picker().startArrow(BOLT, undefined, { min: 2, max: 3 }));

    act(() => picker().finish());
    expect(picker().pending).not.toBeNull();

    fireEvent.click(cardElement(2, ZoneName.TABLE, 21));
    act(() => picker().finish());
    expect(picker().pending).not.toBeNull();

    fireEvent.click(cardElement(2, ZoneName.TABLE, 22));
    act(() => picker().finish());
    expect(picker().pending).toBeNull();
    expect(game.createArrow).toHaveBeenCalledTimes(2);
  });

  it('finishes a pick with no minimum at once', () => {
    const { picker, game } = renderPicker();
    act(() => picker().startArrow(BOLT, undefined, { min: 0, max: 2 }));
    act(() => picker().finish());
    expect(picker().pending).toBeNull();
    expect(game.createArrow).not.toHaveBeenCalled();
  });

  it('marks a trigger-ordering pick and calls onComplete only when targets are completed', () => {
    const { picker } = renderPicker();
    const onComplete = vi.fn();
    act(() => picker().startArrow(BOLT, undefined, { min: 1, max: 1 }, undefined, {
      triggerOrdering: true,
      onComplete,
    }));
    expect(picker().pending).toMatchObject({ kind: 'arrow', triggerOrdering: true });

    fireEvent.click(cardElement(2, ZoneName.TABLE, 21));
    expect(picker().pending).toBeNull();
    expect(onComplete).toHaveBeenCalledTimes(1);

    act(() => picker().startArrow(BOLT, undefined, { min: 1, max: 1 }, undefined, {
      triggerOrdering: true,
      onComplete,
    }));
    act(() => picker().cancel());
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('does not start a pick that takes no targets', () => {
    const { picker } = renderPicker();
    act(() => picker().startArrow(BOLT, undefined, { min: 0, max: 0 }));
    expect(picker().pending).toBeNull();
  });

  it('cancels the rest of a multi-pick on Escape, sending nothing more', () => {
    const { picker, game } = renderPicker();
    const a = cardElement(2, ZoneName.TABLE, 21);
    const b = cardElement(2, ZoneName.TABLE, 22);
    act(() => picker().startArrow(BOLT, undefined, { min: 1, max: 3 }));

    fireEvent.click(a);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(picker().pending).toBeNull();

    fireEvent.click(b);
    expect(game.createArrow).toHaveBeenCalledTimes(1);
  });

  it('draws the arrow to a player\'s life total', () => {
    const { picker, game } = renderPicker();
    const life = addElement({ 'data-arrow-target-kind': 'player', 'data-arrow-target-player-id': '2' });
    act(() => picker().startArrow(BOLT));

    fireEvent.click(life);

    expect(vi.mocked(game.createArrow).mock.calls).toEqual([arrow(10, { targetPlayerId: 2 })]);
  });

  it('plays a local hand card before drawing its arrow', async () => {
    const { picker, game } = renderPicker();
    const target = cardElement(2, ZoneName.TABLE, 20);
    act(() => picker().startArrow({ playerId: 1, zone: ZoneName.HAND, cardId: 30, name: 'Shock' }));

    fireEvent.click(target);

    await vi.waitFor(() => expect(game.createArrow).toHaveBeenCalled());
    expect(vi.mocked(game.moveCard).mock.calls[0][1]).toMatchObject({ startZone: ZoneName.HAND, targetZone: ZoneName.STACK });
    expect(vi.mocked(game.createArrow).mock.calls).toEqual([
      arrow(30, { targetPlayerId: 2, targetZone: ZoneName.TABLE, targetCardId: 20 }, ZoneName.STACK),
    ]);
  });

  it('cancels an arrow on its source card, on empty space and on Escape, sending nothing', () => {
    const { picker, game } = renderPicker();
    const source = cardElement(1, ZoneName.TABLE, 10);

    act(() => picker().startArrow(BOLT));
    fireEvent.click(source);
    expect(picker().pending).toBeNull();

    act(() => picker().startArrow(BOLT));
    fireEvent.click(document.body);
    expect(picker().pending).toBeNull();

    act(() => picker().startArrow(BOLT));
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(picker().pending).toBeNull();

    act(() => picker().startAttach(BOLT, [11]));
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(picker().pending).toBeNull();
    expect(game.createArrow).not.toHaveBeenCalled();
  });

  it('leaves Escape to an open MUI dialog', () => {
    const { picker } = renderPicker();
    addElement({ class: 'MuiDialog-root', role: 'dialog' });
    act(() => picker().startArrow(BOLT));
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(picker().pending).not.toBeNull();
  });

  it('cancels the pending target on Escape and leaves the selection alone', () => {
    const { result } = renderSeatHook(
      () => ({ selection: useGameSelection(), picker: usePendingTarget(1) }),
      { localPlayerId: 1, seats: [{ playerId: 1 }] },
    );
    const key = makeCardKey(1, ZoneName.TABLE, 5);
    act(() => result().selection.setSelectedCardKeys(new Set([key])));
    act(() => result().picker.startArrow(BOLT));

    fireEvent.keyDown(window, { key: 'Escape' });

    expect(result().picker.pending).toBeNull();
    expect(result().selection.selectedCardKeys).toEqual(new Set([key]));
  });

  it('cancels a pending target before an arrow being dragged on Escape', () => {
    const container = addElement({}) as HTMLDivElement;
    const { result } = renderSeatHook(
      () => ({
        picker: usePendingTarget(1),
        drag: useArrowDrag({ containerRef: { current: container }, cardRegistry: createCardRegistry(), onDrop: vi.fn() }),
      }),
      { localPlayerId: 1, seats: [{ playerId: 1 }] },
    );
    const source = cardElement(1, ZoneName.TABLE, 10);
    act(() => result().drag.handleBoardMouseDown(
      { button: 2, target: source, clientX: 10, clientY: 10 } as unknown as React.MouseEvent<HTMLDivElement>,
    ));
    act(() => result().picker.startArrow(BOLT));

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(result().picker.pending).toBeNull();
    expect(result().drag.sourceKey).not.toBeNull();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(result().drag.sourceKey).toBeNull();
  });

  it('resolves an attach only through a pick, attaching every source', () => {
    const { picker, game } = renderPicker();
    act(() => picker().startAttach(BOLT, [11]));

    fireEvent.click(cardElement(1, ZoneName.TABLE, 12));
    expect(picker().pending?.kind).toBe('attach');

    let picked = false;
    act(() => {
      picked = picker().pickAttachTarget({ kind: 'card', playerId: 1, zone: ZoneName.TABLE, cardId: 12 });
    });
    expect(picked).toBe(true);
    expect(vi.mocked(game.attachCard).mock.calls.map(([, params]) => params)).toEqual([
      { startZone: ZoneName.TABLE, cardId: 10, targetPlayerId: 1, targetZone: ZoneName.TABLE, targetCardId: 12 },
      { startZone: ZoneName.TABLE, cardId: 11, targetPlayerId: 1, targetZone: ZoneName.TABLE, targetCardId: 12 },
    ]);
    expect(picker().pending).toBeNull();
  });

  it('cancels an attach on one of its sources, and ignores picks while nothing is pending', () => {
    const { picker, game } = renderPicker();
    expect(picker().pickAttachTarget({ kind: 'card', playerId: 1, zone: ZoneName.TABLE, cardId: 12 })).toBe(false);
    expect(picker().pick({ kind: 'player', playerId: 2 })).toBe(false);

    act(() => picker().startAttach(BOLT, [11]));
    let picked = false;
    act(() => {
      picked = picker().pickAttachTarget({ kind: 'card', playerId: 1, zone: ZoneName.TABLE, cardId: 11 });
    });
    expect(picked).toBe(true);
    expect(picker().pending).toBeNull();

    act(() => picker().startArrow(BOLT));
    expect(picker().pickAttachTarget({ kind: 'card', playerId: 1, zone: ZoneName.TABLE, cardId: 12 })).toBe(false);
    expect(game.attachCard).not.toHaveBeenCalled();
  });

  it('resolves a pick started in the same handler, before a re-render', () => {
    const { picker, game } = renderPicker();
    act(() => {
      picker().startArrow(BOLT);
      expect(picker().pick({ kind: 'player', playerId: 2 })).toBe(true);
    });
    expect(vi.mocked(game.createArrow).mock.calls).toEqual([arrow(10, { targetPlayerId: 2 })]);
  });

  it('leaves the pick pending, reporting false, until the game id is known', () => {
    const { result } = renderSeatHook(() => usePendingTarget(undefined), { localPlayerId: 1, seats: [{ playerId: 1 }] });
    act(() => result().startArrow(BOLT));
    let picked = true;
    act(() => {
      picked = result().pick({ kind: 'player', playerId: 2 });
    });
    expect(picked).toBe(false);
    expect(result().pending).not.toBeNull();
  });

  it('follows the pointer only while a pick is pending, without changing the picker', () => {
    const { picker } = renderPicker();
    fireEvent.mouseMove(window, { clientX: 5, clientY: 6 });
    expect(picker().pointer.get()).toBeNull();

    act(() => picker().startArrow(BOLT));
    const during = picker();
    fireEvent.mouseMove(window, { clientX: 50, clientY: 60 });
    expect(picker().pointer.get()).toEqual({ x: 50, y: 60 });
    expect(picker()).toBe(during);

    act(() => picker().cancel());
    expect(picker().pointer.get()).toBeNull();
  });

  it('stores optional valid-targets metadata on the pending arrow pick', () => {
    const { picker } = renderPicker();
    const targets: ValidTargets = {
      cardKeys: new Set(['2-table-21']),
      unknownCardKeys: new Set(),
      playerKeys: new Set(),
      wardCostsByCardKey: new Map(),
      minTargets: 1,
      maxTargets: 2,
      promptText: 'Choose target creature',
      targetZones: [ZoneName.TABLE],
      allowDuplicateTargets: false,
    };
    act(() => picker().startArrow(BOLT, undefined, { min: 1, max: 2 }, targets));
    expect(picker().pending).toMatchObject({ kind: 'arrow', targets });
  });

  it('clearPicked deletes only outgoing arrows from the active source and resets picked to 0', () => {
    const { picker, game, store } = renderPicker();
    act(() => {
      picker().startArrow(BOLT, undefined, { min: 2, max: 3 }, spellTargets(2, 3, { cards: ['2-table-21'] }));
      picker().pick({ kind: 'card', playerId: 2, zone: ZoneName.TABLE, cardId: 21 });
      // Server echoes the arrow for card 21, plus an unrelated arrow from card 99.
      store.dispatch(games.Actions.arrowCreated({
        gameId: 1,
        playerId: 1,
        data: {
          arrowInfo: {
            id: 101,
            startPlayerId: 1,
            startZone: ZoneName.TABLE,
            startCardId: 10,
            targetPlayerId: 2,
            targetZone: ZoneName.TABLE,
            targetCardId: 21,
          },
        } as never,
      }));
      store.dispatch(games.Actions.arrowCreated({
        gameId: 1,
        playerId: 1,
        data: {
          arrowInfo: {
            id: 102,
            startPlayerId: 1,
            startZone: ZoneName.TABLE,
            startCardId: 99,
            targetPlayerId: 2,
            targetZone: ZoneName.TABLE,
            targetCardId: 22,
          },
        } as never,
      }));
    });
    expect(picker().pending).toMatchObject({ kind: 'arrow', picked: 1 });
    expect(picker().pickedKeys).toEqual(new Set(['2-table-21']));

    act(() => picker().clearPicked?.());

    expect(game.deleteArrow).toHaveBeenCalledExactlyOnceWith(1, { arrowId: 101 });
    expect(picker().pending).toMatchObject({ kind: 'arrow', picked: 0 });
    expect(picker().pickedKeys).toEqual(new Set());
  });

  it('syncs picked and pickedKeys from live Redux arrows and toggles off an already-picked target', () => {
    const { picker, game, store } = renderPicker();
    const target = cardElement(2, ZoneName.TABLE, 21);

    act(() => {
      store.dispatch(games.Actions.arrowCreated({
        gameId: 1,
        playerId: 1,
        data: {
          arrowInfo: {
            id: 201,
            startPlayerId: 1,
            startZone: ZoneName.TABLE,
            startCardId: 10,
            targetPlayerId: 2,
            targetZone: ZoneName.TABLE,
            targetCardId: 21,
          },
        } as never,
      }));
      picker().startArrow(BOLT, undefined, { min: 1, max: 1 }, spellTargets(1, 1, { cards: ['2-table-21'] }));
    });

    expect(picker().pending).toMatchObject({ kind: 'arrow', picked: 1 });
    expect(picker().pickedKeys).toEqual(new Set(['2-table-21']));

    // Clicking the already-picked target deletes its arrow and does NOT auto-finish.
    fireEvent.click(target);

    expect(game.createArrow).not.toHaveBeenCalled();
    expect(game.deleteArrow).toHaveBeenCalledExactlyOnceWith(1, { arrowId: 201 });
    expect(picker().pending).toMatchObject({ kind: 'arrow', picked: 0 });
    expect(picker().pickedKeys).toEqual(new Set());

    // Echo deletion from server keeps state clean.
    act(() => {
      store.dispatch(games.Actions.arrowDeleted({
        gameId: 1,
        playerId: 1,
        data: { arrowId: 201 } as never,
      }));
    });
    expect(picker().pending).toMatchObject({ kind: 'arrow', picked: 0 });
    expect(picker().pickedKeys).toEqual(new Set());
  });

  it('ignores rapid duplicate clicks before the server echoes createArrow', () => {
    const { picker, game, store } = renderPicker();
    const target = cardElement(2, ZoneName.TABLE, 21);
    act(() => picker().startArrow(BOLT, undefined, { min: 1, max: 3 }, spellTargets(1, 3, { cards: ['2-table-21'] })));

    fireEvent.click(target);
    fireEvent.click(target);

    expect(game.createArrow).toHaveBeenCalledTimes(1);
    expect(game.deleteArrow).not.toHaveBeenCalled();
    expect(picker().pending).toMatchObject({ kind: 'arrow', picked: 1 });
    expect(picker().pickedKeys).toEqual(new Set(['2-table-21']));

    // Once the server echoes arrow 301, clicking again toggles it off.
    act(() => {
      store.dispatch(games.Actions.arrowCreated({
        gameId: 1,
        playerId: 1,
        data: {
          arrowInfo: {
            id: 301,
            startPlayerId: 1,
            startZone: ZoneName.TABLE,
            startCardId: 10,
            targetPlayerId: 2,
            targetZone: ZoneName.TABLE,
            targetCardId: 21,
          },
        } as never,
      }));
    });
    fireEvent.click(target);

    expect(game.deleteArrow).toHaveBeenCalledExactlyOnceWith(1, { arrowId: 301 });
    expect(picker().pending).toMatchObject({ kind: 'arrow', picked: 0 });
    expect(picker().pickedKeys).toEqual(new Set());
  });

  it('allows clicking the same target multiple times when allowDuplicateTargets is true', () => {
    const { picker, game, store } = renderPicker();
    const targets: ValidTargets = {
      cardKeys: new Set(['2-table-21']),
      unknownCardKeys: new Set(),
      playerKeys: new Set(),
      wardCostsByCardKey: new Map(),
      minTargets: 2,
      maxTargets: 2,
      promptText: '',
      targetZones: [ZoneName.TABLE],
      allowDuplicateTargets: true,
    };
    const target = cardElement(2, ZoneName.TABLE, 21);
    act(() => {
      store.dispatch(games.Actions.arrowCreated({
        gameId: 1,
        playerId: 1,
        data: {
          arrowInfo: {
            id: 401,
            startPlayerId: 1,
            startZone: ZoneName.TABLE,
            startCardId: 10,
            targetPlayerId: 2,
            targetZone: ZoneName.TABLE,
            targetCardId: 21,
          },
        } as never,
      }));
      picker().startArrow(BOLT, undefined, { min: 2, max: 2 }, targets);
    });

    fireEvent.click(target);
    expect(picker().pending).toMatchObject({ kind: 'arrow', picked: 1 });
    fireEvent.click(target);
    expect(picker().pending).toBeNull();
    expect(game.createArrow).toHaveBeenCalledTimes(2);
    expect(game.deleteArrow).not.toHaveBeenCalled();
  });

  it('a free-form pick with no spell targets draws another arrow to an already-targeted card', () => {
    const { picker, game, store } = renderPicker();
    act(() => {
      store.dispatch(games.Actions.arrowCreated({
        gameId: 1,
        playerId: 1,
        data: {
          arrowInfo: {
            id: 601,
            startPlayerId: 1,
            startZone: ZoneName.TABLE,
            startCardId: 10,
            targetPlayerId: 2,
            targetZone: ZoneName.TABLE,
            targetCardId: 21,
          },
        } as never,
      }));
      picker().startArrow(BOLT);
    });
    expect(picker().pending).toMatchObject({ kind: 'arrow', picked: 0 });

    fireEvent.click(cardElement(2, ZoneName.TABLE, 21));

    expect(game.deleteArrow).not.toHaveBeenCalled();
    expect(vi.mocked(game.createArrow).mock.calls).toEqual([
      arrow(10, { targetPlayerId: 2, targetZone: ZoneName.TABLE, targetCardId: 21 }),
    ]);
    expect(picker().pending).toBeNull();
  });

  it('tracks and toggles off a player target using player arrowTargetKey', () => {
    const { picker, game, store } = renderPicker();
    const life = addElement({ 'data-arrow-target-kind': 'player', 'data-arrow-target-player-id': '2' });
    act(() => {
      picker().startArrow(BOLT, undefined, { min: 1, max: 2 }, spellTargets(1, 2, { players: ['player:2'] }));
    });

    fireEvent.click(life);
    expect(picker().pickedKeys).toEqual(new Set(['player:2']));

    act(() => {
      store.dispatch(games.Actions.arrowCreated({
        gameId: 1,
        playerId: 1,
        data: {
          arrowInfo: {
            id: 501,
            startPlayerId: 1,
            startZone: ZoneName.TABLE,
            startCardId: 10,
            targetPlayerId: 2,
            targetZone: '',
            targetCardId: -1,
          },
        } as never,
      }));
    });

    fireEvent.click(life);
    expect(game.deleteArrow).toHaveBeenCalledExactlyOnceWith(1, { arrowId: 501 });
    expect(picker().pickedKeys).toEqual(new Set());
    expect(picker().pending).toMatchObject({ kind: 'arrow', picked: 0 });
  });

  describe('multi-slot target stepping', () => {
    const makeSlot = (overrides: Partial<ValidTargets> = {}): ValidTargets => ({
      cardKeys: new Set(),
      unknownCardKeys: new Set(),
      playerKeys: new Set(),
      wardCostsByCardKey: new Map(),
      minTargets: 1,
      maxTargets: 1,
      promptText: '',
      targetZones: [ZoneName.TABLE],
      allowDuplicateTargets: false,
      targetUnique: false,
      ...overrides,
    });

    it('auto-advances through slots when reaching max, swaps targets, and finishes after the last slot', () => {
      const { picker, game } = renderPicker();
      const slot0 = makeSlot({
        cardKeys: new Set(['2-table-21']),
        promptText: 'First target',
      });
      const slot1 = makeSlot({
        cardKeys: new Set(['1-grave-33']),
        targetZones: [ZoneName.GRAVE],
        promptText: 'Second target',
      });
      const targets: ValidTargets = { ...slot0, slots: [slot0, slot1] };
      const c21 = cardElement(2, ZoneName.TABLE, 21);
      const c33 = cardElement(1, ZoneName.GRAVE, 33);

      act(() => picker().startArrow(BOLT, undefined, { min: 1, max: 1 }, targets));
      expect(picker().pending).toMatchObject({
        kind: 'arrow',
        slotIndex: 0,
        min: 1,
        max: 1,
        picked: 0,
      });
      expect(picker().pending).toMatchObject({ kind: 'arrow', targets: { promptText: 'First target' } });

      // Slot 1 card is rejected while on slot 0.
      fireEvent.click(c33);
      expect(game.createArrow).not.toHaveBeenCalled();

      // Picking slot 0 card auto-advances to slot 1.
      fireEvent.click(c21);
      expect(picker().pending).toMatchObject({
        kind: 'arrow',
        slotIndex: 1,
        min: 1,
        max: 1,
        picked: 0,
      });
      expect(picker().pending).toMatchObject({ kind: 'arrow', targets: { promptText: 'Second target' } });

      // Picking slot 1 card finishes the pick.
      fireEvent.click(c33);
      expect(picker().pending).toBeNull();
      expect(game.createArrow).toHaveBeenCalledTimes(2);
    });

    it('supports nextSlot, backSlot, and finish advancing earlier slots when min is satisfied', () => {
      const { picker } = renderPicker();
      const slot0 = makeSlot({
        cardKeys: new Set(['2-table-21', '2-table-22']),
        minTargets: 1,
        maxTargets: 2,
        promptText: 'Slot 0',
      });
      const slot1 = makeSlot({
        cardKeys: new Set(['2-table-23', '2-table-24']),
        minTargets: 0,
        maxTargets: 2,
        promptText: 'Slot 1',
      });
      const targets: ValidTargets = { ...slot0, slots: [slot0, slot1] };

      act(() => picker().startArrow(BOLT, undefined, { min: 1, max: 2 }, targets));

      // Cannot advance below min.
      act(() => picker().nextSlot?.());
      expect(picker().pending).toMatchObject({ kind: 'arrow', slotIndex: 0 });
      act(() => picker().finish());
      expect(picker().pending).toMatchObject({ kind: 'arrow', slotIndex: 0 });

      // Pick 1 (meets min=1, below max=2).
      act(() => {
        picker().pick({ kind: 'card', playerId: 2, zone: ZoneName.TABLE, cardId: 21 });
      });
      expect(picker().pending).toMatchObject({ kind: 'arrow', slotIndex: 0, picked: 1 });

      // Finish advances to slot 1 instead of closing.
      act(() => picker().finish());
      expect(picker().pending).toMatchObject({ kind: 'arrow', slotIndex: 1, picked: 0, min: 0, max: 2 });
      expect(picker().pending).toMatchObject({ kind: 'arrow', targets: { promptText: 'Slot 1' } });

      // Back restores slot 0 with picked=1 and slot 0 targets.
      act(() => picker().backSlot?.());
      expect(picker().pending).toMatchObject({ kind: 'arrow', slotIndex: 0, picked: 1, min: 1, max: 2 });
      expect(picker().pending).toMatchObject({ kind: 'arrow', targets: { promptText: 'Slot 0' } });

      // nextSlot moves forward again; finish on last slot closes because min=0.
      act(() => picker().nextSlot?.());
      expect(picker().pending).toMatchObject({ kind: 'arrow', slotIndex: 1 });
      act(() => picker().finish());
      expect(picker().pending).toBeNull();
    });

    it('excludes earlier-slot keys when targetUnique is true and restores them if toggled off', () => {
      const { picker, game, store } = renderPicker();
      const slot0 = makeSlot({
        cardKeys: new Set(['2-table-21', '2-table-22']),
        promptText: 'First creature',
      });
      const slot1 = makeSlot({
        cardKeys: new Set(['2-table-21', '2-table-22']),
        wardCostsByCardKey: new Map([['2-table-21', ['{2}']]]),
        promptText: 'Another creature',
        targetUnique: true,
      });
      const targets: ValidTargets = { ...slot0, slots: [slot0, slot1] };
      const c21 = cardElement(2, ZoneName.TABLE, 21);

      act(() => picker().startArrow(BOLT, undefined, { min: 1, max: 1 }, targets));
      fireEvent.click(c21);

      // Server echoes slot 0 arrow.
      act(() => {
        store.dispatch(games.Actions.arrowCreated({
          gameId: 1,
          playerId: 1,
          data: {
            arrowInfo: {
              id: 701,
              startPlayerId: 1,
              startZone: ZoneName.TABLE,
              startCardId: 10,
              targetPlayerId: 2,
              targetZone: ZoneName.TABLE,
              targetCardId: 21,
            },
          } as never,
        }));
      });

      const slot1Pending = picker().pending;
      expect(slot1Pending?.kind).toBe('arrow');
      if (slot1Pending?.kind === 'arrow') {
        expect(slot1Pending.slotIndex).toBe(1);
        expect(slot1Pending.targets?.cardKeys.has('2-table-21')).toBe(false);
        expect(slot1Pending.targets?.cardKeys.has('2-table-22')).toBe(true);
        expect(slot1Pending.targets?.wardCostsByCardKey.has('2-table-21')).toBe(false);
      }

      // Clicking or picking the excluded card does nothing.
      fireEvent.click(c21);
      expect(game.createArrow).toHaveBeenCalledTimes(1);
      let pickedExcluded = true;
      act(() => {
        pickedExcluded = picker().pick({ kind: 'card', playerId: 2, zone: ZoneName.TABLE, cardId: 21 });
      });
      expect(pickedExcluded).toBe(false);
      expect(game.createArrow).toHaveBeenCalledTimes(1);

      // Going back to slot 0 and toggling off card 21 deletes its arrow and stays on slot 0.
      act(() => picker().backSlot?.());
      expect(picker().pending).toMatchObject({ kind: 'arrow', slotIndex: 0, picked: 1 });
      fireEvent.click(c21);
      expect(game.deleteArrow).toHaveBeenCalledExactlyOnceWith(1, { arrowId: 701 });
      expect(picker().pending).toMatchObject({ kind: 'arrow', slotIndex: 0, picked: 0 });
    });

    it('clearPicked deletes outgoing arrows and resets multi-slot state to slot 0', () => {
      const { picker, game, store } = renderPicker();
      const slot0 = makeSlot({ cardKeys: new Set(['2-table-21']), promptText: 'Slot 0' });
      const slot1 = makeSlot({ cardKeys: new Set(['2-table-22']), promptText: 'Slot 1' });
      const targets: ValidTargets = { ...slot0, slots: [slot0, slot1] };

      act(() => {
        picker().startArrow(BOLT, undefined, { min: 1, max: 1 }, targets);
        picker().pick({ kind: 'card', playerId: 2, zone: ZoneName.TABLE, cardId: 21 });
        store.dispatch(games.Actions.arrowCreated({
          gameId: 1,
          playerId: 1,
          data: {
            arrowInfo: {
              id: 801,
              startPlayerId: 1,
              startZone: ZoneName.TABLE,
              startCardId: 10,
              targetPlayerId: 2,
              targetZone: ZoneName.TABLE,
              targetCardId: 21,
            },
          } as never,
        }));
      });
      expect(picker().pending).toMatchObject({ kind: 'arrow', slotIndex: 1, picked: 0 });

      act(() => picker().clearPicked?.());

      expect(game.deleteArrow).toHaveBeenCalledExactlyOnceWith(1, { arrowId: 801 });
      expect(picker().pending).toMatchObject({ kind: 'arrow', slotIndex: 0, picked: 0 });
      expect(picker().pending).toMatchObject({ kind: 'arrow', targets: { promptText: 'Slot 0' } });
    });
  });
});
