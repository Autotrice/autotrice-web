import { ZoneName } from '@autotrice/sockatrice';
import { act, renderHook } from '@testing-library/react';
import type { DragEndEvent } from '@dnd-kit/core';

const { mockUseWebClient } = vi.hoisted(() => ({ mockUseWebClient: vi.fn() }));
vi.mock('@autotrice/data/react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@autotrice/data/react')>();
  return { ...actual, useWebClient: mockUseWebClient };
});

const { mockState, mockStore, mockLookupCard } = vi.hoisted(() => {
  const state = { current: {} as unknown };
  return {
    mockState: state,
    mockStore: { getState: () => state.current },
    mockLookupCard: vi.fn(),
  };
});
vi.mock('react-redux', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-redux')>();
  return { ...actual, useStore: () => mockStore };
});
vi.mock('@app/services', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@app/services')>();
  return { ...actual, lookupCard: mockLookupCard };
});

const { mockPushToast } = vi.hoisted(() => ({ mockPushToast: vi.fn() }));
vi.mock('@app/components', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@app/components')>()),
  usePushToast: () => mockPushToast,
}));
const mockTranslate = vi.hoisted(() => (key: string) => key);
vi.mock('react-i18next', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-i18next')>();
  return { ...actual, useTranslation: () => ({ t: mockTranslate }) };
});

import { useGameDnd } from './useGameDnd';
import { ESCAPE_SELECTION, registerEscape } from './escapeStack';

function makeWebClient() {
  return {
    request: {
      game: {
        moveCard: vi.fn(),
        dumpZone: vi.fn(),
      },
    },
  } as any;
}

function clientRect(left: number, top: number, width: number, height: number) {
  return { left, top, width, height, right: left + width, bottom: top + height } as any;
}

describe('useGameDnd', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockState.current = { games: { games: {} } };
  });

  describe('handleDragStart', () => {
    it('cancels the pending arrow, whatever is dragged', () => {
      mockUseWebClient.mockReturnValue(makeWebClient());
      const cancelPendingArrow = vi.fn();
      const { result } = renderHook(() => useGameDnd({ gameId: 42, judgeTarget: () => undefined, cancelPendingArrow }));

      result.current.handleDragStart({ active: { id: 1, data: { current: undefined } } } as never);

      expect(cancelPendingArrow).toHaveBeenCalledTimes(1);
    });

    it('holds Escape for the drag sensor until the drag ends', () => {
      mockUseWebClient.mockReturnValue(makeWebClient());
      const clearSelection = vi.fn(() => true);
      const unregisterSelection = registerEscape(ESCAPE_SELECTION, clearSelection);
      const { result, unmount } = renderHook(() =>
        useGameDnd({ gameId: 42, judgeTarget: () => undefined, cancelPendingArrow: vi.fn() }));
      const sensor = vi.fn();
      const press = () => {
        const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
        document.body.dispatchEvent(event);
        return event;
      };

      try {
        result.current.handleDragStart({ active: { id: 1, data: { current: undefined } } } as never);
        window.addEventListener('keydown', sensor);
        const during = press();
        expect(sensor).toHaveBeenCalledTimes(1);
        expect(during.defaultPrevented).toBe(false);
        expect(clearSelection).not.toHaveBeenCalled();

        result.current.handleDragCancel();
        expect(press().defaultPrevented).toBe(true);
        expect(clearSelection).toHaveBeenCalledTimes(1);
      } finally {
        window.removeEventListener('keydown', sensor);
        unmount();
        unregisterSelection();
      }
    });

    it('releases the drag layer on unmount', () => {
      mockUseWebClient.mockReturnValue(makeWebClient());
      const clearSelection = vi.fn(() => true);
      const unregisterSelection = registerEscape(ESCAPE_SELECTION, clearSelection);
      const { result, unmount } = renderHook(() =>
        useGameDnd({ gameId: 42, judgeTarget: () => undefined, cancelPendingArrow: vi.fn() }));

      result.current.handleDragStart({ active: { id: 1, data: { current: undefined } } } as never);
      unmount();
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));

      expect(clearSelection).toHaveBeenCalledTimes(1);
      unregisterSelection();
    });

    it('lands nothing that is not a seat drag', () => {
      mockUseWebClient.mockReturnValue(makeWebClient());
      const { result } = renderHook(() => useGameDnd({ gameId: 42, judgeTarget: () => undefined, cancelPendingArrow: vi.fn() }));
      const rect = clientRect(0, 0, 100, 100);
      const zone = { id: 'row', node: { current: null }, data: { current: { targetZone: ZoneName.TABLE } } };

      expect(result.current.collisionDetection({
        active: { id: 'a', data: { current: { card: { id: 1 } } } },
        collisionRect: rect,
        droppableRects: new Map([['row', rect]]),
        droppableContainers: [zone],
        pointerCoordinates: { x: 50, y: 50 },
      } as any)).toEqual([]);
    });
  });

  describe('seat drags', () => {
    const seatSource = (overrides: Record<string, unknown> = {}) => ({
      kind: 'seat',
      seatPlayerId: 2,
      zone: 'battlefield',
      cards: [{ id: '20' }],
      activationDistance: 4,
      ...overrides,
    });
    const seatZone = (id: string, priority: number, overrides: Record<string, unknown> = {}) => ({
      id,
      node: { current: null },
      data: {
        current: {
          kind: 'seat-drop',
          seatPlayerId: 2,
          priority,
          resolve: () => ({ zone: 'graveyard' }),
          ...overrides,
        },
      },
    });

    function setupSeat({ judgeTarget = () => undefined, isJudge = false }: {
      judgeTarget?: (owner: number) => number | undefined;
      isJudge?: boolean;
    } = {}) {
      mockUseWebClient.mockReturnValue(makeWebClient());
      const moveCard = vi.fn();
      const clearSelection = vi.fn();
      const { result } = renderHook(() =>
        useGameDnd({
          gameId: 42,
          judgeTarget,
          isJudge,
          cancelPendingArrow: vi.fn(),
          clearSelection,
          moveCard,
        }),
      );
      return { result, moveCard, clearSelection };
    }

    function seatDrop(source: object, over: ReturnType<typeof seatZone> | null) {
      return {
        active: { id: 'seat-2-battlefield', data: { current: source }, rect: { current: { initial: null } } },
        activatorEvent: { clientX: 10, clientY: 10 },
        delta: { x: 5, y: 5 },
        over: over && { id: over.id, data: over.data },
      } as unknown as DragEndEvent;
    }

    it('hit-tests seat zones at the pointer: the accepting zone with the highest priority wins', () => {
      const { result } = setupSeat();
      const rect = clientRect(0, 0, 100, 100);
      const dialog = seatZone('dialog', 90);
      const board = seatZone('board', 50, { seatPlayerId: 1, acceptsOtherSeats: true });
      const otherSeatPile = seatZone('pile', 99, { seatPlayerId: 1 });
      const structured = { id: 'structured', node: { current: null }, data: { current: { targetZone: 'grave' } } };
      const collisions = result.current.collisionDetection({
        active: { id: 'a', data: { current: seatSource() } },
        collisionRect: rect,
        droppableRects: new Map([['dialog', rect], ['board', rect], ['pile', rect], ['structured', rect]]),
        droppableContainers: [board, dialog, otherSeatPile, structured],
        pointerCoordinates: { x: 50, y: 50 },
      } as any);

      expect(collisions.map((c) => c.id)).toEqual(['dialog', 'board']);
    });

    it.each([[false, true], [true, true], [false, false]])('respects the front panel (%s, %s)', (reversed, accepting) => {
      const { result, moveCard } = setupSeat();
      const rect = clientRect(0, 0, 100, 100);
      const graveNode = document.createElement('div');
      const exileNode = document.createElement('div');
      const card = document.createElement('span');
      exileNode.append(card);
      const grave = { ...seatZone('grave', 100), node: { current: graveNode } };
      const exile = {
        ...seatZone('exile', 90, { seatPlayerId: accepting ? 2 : 3, resolve: () => ({ zone: 'exile' }) }),
        node: { current: exileNode },
      };
      const original = Object.getOwnPropertyDescriptor(document, 'elementsFromPoint');
      Object.defineProperty(document, 'elementsFromPoint', { configurable: true, value: () => [card, exileNode, graveNode] });
      try {
        const containers = reversed ? [exile, grave] : [grave, exile];
        const collisions = result.current.collisionDetection({
          active: { id: 'a', data: { current: seatSource() } },
          collisionRect: rect,
          droppableRects: new Map([['grave', rect], ['exile', rect]]),
          droppableContainers: containers,
          pointerCoordinates: { x: 50, y: 50 },
        } as any);
        if (!accepting) {
          expect(collisions).toEqual([]);
          return;
        }
        expect(collisions.map((c) => c.id)).toEqual(['exile']);
        result.current.handleDragEnd(seatDrop(seatSource(), containers.find((c) => c.id === collisions[0].id)!));
        expect(moveCard).toHaveBeenCalledWith(expect.objectContaining({ targetZone: ZoneName.EXILE }));
      } finally {
        if (original) {
          Object.defineProperty(document, 'elementsFromPoint', original);
        } else {
          Reflect.deleteProperty(document, 'elementsFromPoint');
        }
      }
    });

    it('sends the planned move through the move path and ends the selection', () => {
      const { result, moveCard, clearSelection } = setupSeat();

      result.current.handleDragEnd(seatDrop(seatSource(), seatZone('pile', 10)));

      expect(moveCard).toHaveBeenCalledTimes(1);
      expect(moveCard).toHaveBeenCalledWith(
        expect.objectContaining({ startPlayerId: 2, startZone: ZoneName.TABLE, targetZone: ZoneName.GRAVE }),
      );
      expect(clearSelection).toHaveBeenCalledTimes(1);
    });

    it('re-requests a stale library view and reports a refused refresh', () => {
      mockState.current = {
        games: {
          games: {
            42: {
              localPlayerId: 2,
              players: {
                2: {
                  zones: {
                    deck: { revealedCards: [{ id: 1, name: 'Island' }], revealedIsReversed: false, cardCount: 30 },
                  },
                },
              },
            },
          },
        },
      };
      const { result, moveCard } = setupSeat();
      const webClient = mockUseWebClient.mock.results.at(-1)!.value as ReturnType<typeof makeWebClient>;

      result.current.handleDragEnd(seatDrop(
        seatSource({ zone: 'library', cards: [{ id: '0' }] }),
        seatZone('pile', 10),
      ));

      expect(moveCard).not.toHaveBeenCalled();
      expect(webClient.request.game.dumpZone).toHaveBeenCalledWith(
        42,
        { playerId: 2, zoneName: ZoneName.DECK, numberCards: 1, isReversed: false },
        expect.any(Function),
      );
      const onError = vi.mocked(webClient.request.game.dumpZone).mock.calls[0][2]!;
      onError(99, {} as never);
      expect(mockPushToast).toHaveBeenCalledExactlyOnceWith(
        expect.any(String),
        { severity: 'error', sessionScoped: true },
      );
    });

    describe('a click on a battlefield card (#189)', () => {
      const bf = () => seatZone('bf', 50, {
        resolve: () => ({
          zone: 'battlefield', playerId: 2, slot: { row: 0, col: 1 }, grid: { rows: 3, cols: 8 }, free: { x: 400, y: 300 },
        }),
      });
      const dropWith = (delta: { x: number; y: number }, source: object) => ({
        ...seatDrop(source, bf()),
        delta,
      }) as unknown as DragEndEvent;

      it('leaves the card where it was and reports the press as a click when it barely moved', () => {
        const { result, moveCard } = setupSeat();
        const onRelease = vi.fn();
        result.current.handleDragEnd(dropWith({ x: 5, y: 3 }, seatSource({ onRelease })));
        expect(moveCard).not.toHaveBeenCalled();
        expect(onRelease).toHaveBeenCalledTimes(1);
      });

      it('moves the card, at the grab offset, once it moved past the click slop', () => {
        const { result, moveCard } = setupSeat();
        const onRelease = vi.fn();
        result.current.handleDragEnd(dropWith({ x: 40, y: 3 }, seatSource({ onRelease })));
        expect(onRelease).not.toHaveBeenCalled();
        expect(moveCard).toHaveBeenCalledWith(
          expect.objectContaining({ cardsToMove: { card: [{ cardId: 20, freeX: 400, freeY: 300 }] } }),
        );
      });
    });

    it('sends a judge’s move of another seat’s cards through Command_Judge, but not a lent-zone move', () => {
      const { result, moveCard } = setupSeat({ judgeTarget: (owner) => (owner === 1 ? undefined : owner) });
      const webClient = mockUseWebClient.mock.results.at(-1)!.value as ReturnType<typeof makeWebClient>;
      const ownBoard = seatZone('board', 50, {
        seatPlayerId: 1,
        resolve: () => ({ zone: 'battlefield', playerId: 1, slot: { row: 0, col: 0 }, grid: { rows: 3, cols: 5 } }),
      });

      result.current.handleDragEnd(seatDrop(seatSource(), seatZone('pile', 10)));
      result.current.handleDragEnd(seatDrop(
        seatSource({ seatPlayerId: 1, zone: 'library', lenderPlayerId: 2, cards: [{ id: '0' }] }),
        ownBoard,
      ));

      expect(webClient.request.game.moveCard).toHaveBeenCalledTimes(1);
      expect(webClient.request.game.moveCard).toHaveBeenCalledWith(
        42,
        expect.objectContaining({ startPlayerId: 2, targetZone: ZoneName.GRAVE }),
        2,
      );
      expect(moveCard).toHaveBeenCalledTimes(1);
      expect(moveCard).toHaveBeenCalledWith(expect.objectContaining({ startPlayerId: 2, startZone: ZoneName.DECK }));
    });

    it('drops a lent card only on the borrower’s battlefield, unless the mover is a judge', () => {
      const lent = seatSource({ seatPlayerId: 1, zone: 'library', lenderPlayerId: 2, cards: [{ id: '0' }] });
      const lenderBoard = seatZone('board', 50, {
        seatPlayerId: 2,
        resolve: () => ({ zone: 'battlefield', playerId: 2, slot: { row: 0, col: 0 }, grid: { rows: 3, cols: 5 } }),
      });

      const player = setupSeat();
      player.result.current.handleDragEnd(seatDrop(lent, lenderBoard));
      expect(player.moveCard).not.toHaveBeenCalled();

      const judge = setupSeat({ isJudge: true });
      judge.result.current.handleDragEnd(seatDrop(lent, lenderBoard));
      expect(judge.moveCard).toHaveBeenCalledWith(
        expect.objectContaining({ startPlayerId: 2, startZone: ZoneName.DECK, targetPlayerId: 2, targetZone: ZoneName.TABLE }),
      );
    });

    it('sends nothing for a drop outside every seat zone', () => {
      const { result, moveCard } = setupSeat();

      result.current.handleDragEnd(seatDrop(seatSource(), null));

      expect(moveCard).not.toHaveBeenCalled();
    });
  });

  describe('face chooser', () => {
    const MDFC = { name: 'Front // Back', layout: 'modal_dfc', faces: [{ name: 'Front' }, { name: 'Back' }] };
    const handSource = { kind: 'seat', seatPlayerId: 2, zone: 'hand', cards: [{ id: '5' }], activationDistance: 4 };
    const stackZone = {
      id: 'stack',
      node: { current: null },
      data: { current: { kind: 'seat-drop', seatPlayerId: 2, priority: 40, resolve: () => ({ zone: 'stack' }) } },
    };
    const drop = () => ({
      active: { id: 'h', data: { current: handSource }, rect: { current: { initial: null } } },
      over: { id: 'stack', data: stackZone.data },
      delta: { x: 10, y: 20 },
      activatorEvent: { clientX: 100, clientY: 200 },
    }) as unknown as DragEndEvent;
    const setup = (rulesCapabilities: bigint) => {
      mockState.current = {
        games: { games: { 42: {
          info: { rulesCapabilities },
          players: { 2: { zones: { hand: { byId: { 5: { name: 'Front // Back' } } } } } },
        } } },
      };
      mockUseWebClient.mockReturnValue(makeWebClient());
      const moveCard = vi.fn();
      const { result } = renderHook(() =>
        useGameDnd({ gameId: 42, judgeTarget: () => undefined, cancelPendingArrow: vi.fn(), moveCard }));
      return { result, moveCard };
    };

    it('offers the faces and sends the chosen one as activeFace', async () => {
      mockLookupCard.mockResolvedValue(MDFC);
      const { result, moveCard } = setup(2n);
      result.current.handleDragEnd(drop());
      await vi.waitFor(() => expect(result.current.faceChooser).not.toBeNull());
      expect(moveCard).not.toHaveBeenCalled();
      expect(result.current.faceChooser!.anchor).toEqual({ x: 110, y: 220 });
      const back = result.current.faceChooser!.items.find((i) => 'label' in i && i.label === 'Back') as { onClick: () => void };
      act(() => back.onClick());
      expect(moveCard).toHaveBeenCalledTimes(1);
      expect(moveCard.mock.calls[0][0].cardsToMove.card).toEqual([{ cardId: 5, activeFace: 'Back' }]);
      expect(result.current.faceChooser).toBeNull();
    });

    it('casts a spell face onto the stack when the card was dropped on the battlefield', async () => {
      mockLookupCard.mockResolvedValue({
        ...MDFC, layout: 'adventure', faces: [{ name: 'Front', typeLine: 'Creature' }, { name: 'Back', typeLine: 'Sorcery — Adventure' }],
      });
      const { result, moveCard } = setup(2n);
      const target = { zone: 'battlefield', playerId: 2, slot: { row: 1, col: 2 }, grid: { rows: 3, cols: 8 } };
      act(() => result.current.moveSeatCards(handSource as never, target as never, { x: 1, y: 1 }));
      await vi.waitFor(() => expect(result.current.faceChooser).not.toBeNull());
      const back = result.current.faceChooser!.items.find((i) => 'label' in i && i.label === 'Back') as { onClick: () => void };
      act(() => back.onClick());
      expect(moveCard.mock.calls[0][0]).toMatchObject({
        targetZone: 'stack', x: -1, y: 0, cardsToMove: { card: [{ cardId: 5, activeFace: 'Back' }] },
      });
    });

    describe('from the graveyard (autotrice#2585)', () => {
      const graveSource = { ...handSource, zone: 'graveyard' };
      const dropFromGrave = (target: object) => ({
        ...drop(),
        active: { id: 'g', data: { current: graveSource }, rect: { current: { initial: null } } },
        over: { id: 'z', data: { current: { kind: 'seat-drop', seatPlayerId: 2, priority: 40, resolve: () => target } } },
      }) as unknown as DragEndEvent;
      const setupGrave = () => {
        const utils = setup(2n);
        const { zones } = (mockState.current as { games: { games: Record<number, { players: Record<number, { zones: object }> }> } })
          .games.games[42].players[2];
        Object.assign(zones, { grave: { byId: { 5: { name: 'Front // Back' } } } });
        return utils;
      };

      it('offers the faces on the stack and sends the chosen one', async () => {
        mockLookupCard.mockResolvedValue({ ...MDFC, layout: 'adventure' });
        const { result, moveCard } = setupGrave();
        result.current.handleDragEnd(dropFromGrave({ zone: 'stack' }));
        await vi.waitFor(() => expect(result.current.faceChooser).not.toBeNull());
        const back = result.current.faceChooser!.items.find((i) => 'label' in i && i.label === 'Back') as { onClick: () => void };
        act(() => back.onClick());
        expect(moveCard).toHaveBeenCalledTimes(1);
        expect(moveCard.mock.calls[0][0]).toMatchObject({
          startZone: 'grave', targetZone: 'stack', cardsToMove: { card: [{ cardId: 5, activeFace: 'Back' }] },
        });
      });

      it('asks nothing when the card is put straight onto the battlefield', async () => {
        mockLookupCard.mockResolvedValue({ ...MDFC, layout: 'adventure' });
        const { result, moveCard } = setupGrave();
        result.current.handleDragEnd(dropFromGrave({
          zone: 'battlefield', playerId: 2, slot: { row: 0, col: 0 }, grid: { rows: 3, cols: 8 },
        }));
        await vi.waitFor(() => expect(moveCard).toHaveBeenCalledTimes(1));
        expect(result.current.faceChooser).toBeNull();
        expect(moveCard.mock.calls[0][0].cardsToMove.card).toEqual([{ cardId: 5 }]);
      });
    });

    describe('a permanent dropped on the battlefield from another zone (autotrice#1731)', () => {
      const battlefield = (playerId = 2) =>
        ({ zone: 'battlefield', playerId, slot: { row: 1, col: 2 }, grid: { rows: 3, cols: 8 } });
      const BEAR = { name: 'Bear', typeLine: 'Creature — Bear' };
      const setupZone = (wireZone: string, card: object = { name: 'Bear' }, judge?: (owner: number) => number | undefined) => {
        setup(2n);
        const { zones } = (mockState.current as { games: { games: Record<number, { players: Record<number, { zones: object }> }> } })
          .games.games[42].players[2];
        Object.assign(zones, { [wireZone]: { byId: { 5: card } } });
        const moveCard = vi.fn();
        const { result } = renderHook(() =>
          useGameDnd({ gameId: 42, judgeTarget: judge ?? (() => undefined), cancelPendingArrow: vi.fn(), moveCard }));
        return { result, moveCard };
      };
      const move = (result: ReturnType<typeof setupZone>['result'], zone: unknown, target: object = battlefield(), extra: object = {}) =>
        act(() => result.current.moveSeatCards({ ...handSource, zone, ...extra } as never, target as never, { x: 1, y: 1 }));
      const pick = (result: ReturnType<typeof setupZone>['result'], label: string) => {
        const item = result.current.faceChooser!.items.find((i) => 'label' in i && i.label === label) as { onClick: () => void };
        act(() => item.onClick());
      };

      it.each([
        ['graveyard', ZoneName.GRAVE],
        ['exile', ZoneName.EXILE],
        [{ kind: 'custom', name: 'command' }, 'command'],
      ])('offers the stack and the battlefield from %j', async (zone, wireZone) => {
        mockLookupCard.mockResolvedValue(BEAR);
        const { result, moveCard } = setupZone(wireZone);
        move(result, zone);
        await vi.waitFor(() => expect(result.current.faceChooser).not.toBeNull());
        expect(moveCard).not.toHaveBeenCalled();
        pick(result, 'ZoneStack.castCommander');
        await vi.waitFor(() => expect(moveCard).toHaveBeenCalledTimes(1));
        expect(moveCard.mock.calls[0][0]).toMatchObject({
          startZone: wireZone, targetPlayerId: 2, targetZone: ZoneName.STACK, x: -1, y: 0, cardsToMove: { card: [{ cardId: 5 }] },
        });

        move(result, zone);
        await vi.waitFor(() => expect(result.current.faceChooser).not.toBeNull());
        pick(result, 'ZoneStack.commanderToBattlefield');
        expect(moveCard).toHaveBeenCalledTimes(2);
        expect(moveCard.mock.calls[1][0]).toMatchObject({ startZone: wireZone, targetZone: ZoneName.TABLE, x: 6, y: 1 });
      });

      it('keeps the drop, once, when the popup is dismissed', async () => {
        mockLookupCard.mockResolvedValue(BEAR);
        const { result, moveCard } = setupZone(ZoneName.EXILE);
        move(result, 'exile');
        await vi.waitFor(() => expect(result.current.faceChooser).not.toBeNull());
        const { dismiss } = result.current.faceChooser!;
        act(() => {
          dismiss();
          dismiss();
        });
        expect(moveCard).toHaveBeenCalledTimes(1);
        expect(moveCard.mock.calls[0][0]).toMatchObject({ targetZone: ZoneName.TABLE, x: 6, y: 1 });
      });

      it('puts the card without the cast path, and keeps an earlier drop when a second popup opens', async () => {
        mockLookupCard.mockResolvedValue(BEAR);
        const { zones } = (setupZone(ZoneName.EXILE), mockState.current as { games: { games: Record<number, { players: Record<number, {
          zones: Record<string, { byId: Record<number, object> }>;
        }> }> } }).games.games[42].players[2];
        zones[ZoneName.EXILE].byId[6] = { name: 'Bear' };
        const moveCard = vi.fn();
        const putCard = vi.fn();
        const { result } = renderHook(() =>
          useGameDnd({ gameId: 42, judgeTarget: () => undefined, cancelPendingArrow: vi.fn(), moveCard, putCard }));
        move(result, 'exile');
        await vi.waitFor(() => expect(result.current.faceChooser).not.toBeNull());
        const first = result.current.faceChooser;
        move(result, 'exile', battlefield(), { cards: [{ id: '6' }] });
        await vi.waitFor(() => expect(result.current.faceChooser).not.toBe(first));
        expect(moveCard).toHaveBeenCalledTimes(1);
        expect(moveCard.mock.calls[0][0]).toMatchObject({ targetZone: ZoneName.TABLE, cardsToMove: { card: [{ cardId: 5 }] } });

        expect(result.current.faceChooser).not.toBeNull();
        pick(result, 'ZoneStack.commanderToBattlefield');
        expect(moveCard).toHaveBeenCalledTimes(1);
        expect(putCard).toHaveBeenCalledTimes(1);
        expect(putCard.mock.calls[0][0]).toMatchObject({ targetZone: ZoneName.TABLE, cardsToMove: { card: [{ cardId: 6 }] } });
      });

      it('asks for the face next when a graveyard card with several is cast', async () => {
        mockLookupCard.mockResolvedValue({
          ...MDFC, layout: 'adventure', faces: [{ name: 'Front', typeLine: 'Creature' }, { name: 'Back', typeLine: 'Sorcery — Adventure' }],
        });
        const { result, moveCard } = setupZone(ZoneName.GRAVE, { name: 'Front // Back' });
        move(result, 'graveyard');
        await vi.waitFor(() => expect(result.current.faceChooser).not.toBeNull());
        pick(result, 'ZoneStack.castCommander');
        await vi.waitFor(() => expect(result.current.faceChooser).not.toBeNull());
        pick(result, 'Back');
        expect(moveCard).toHaveBeenCalledTimes(1);
        expect(moveCard.mock.calls[0][0]).toMatchObject({
          targetZone: ZoneName.STACK, cardsToMove: { card: [{ cardId: 5, activeFace: 'Back' }] },
        });
      });

      it.each([
        ['a land', { typeLine: 'Land — Forest' }],
        ['a land with a spell on its back', { typeLine: 'Land // Creature', faces: [{ name: 'A', typeLine: 'Land' }] }],
        ['a sorcery', { typeLine: 'Sorcery' }],
        ['a card without data', undefined],
      ])('asks nothing for %s', async (_what, meta) => {
        mockLookupCard.mockResolvedValue(meta);
        const { result, moveCard } = setupZone(ZoneName.GRAVE);
        move(result, 'graveyard');
        await vi.waitFor(() => expect(moveCard).toHaveBeenCalledTimes(1));
        expect(result.current.faceChooser).toBeNull();
        expect(moveCard.mock.calls[0][0]).toMatchObject({ targetZone: ZoneName.TABLE });
      });

      it('keeps the drop when the lookup fails, and asks nothing for a face-down card', async () => {
        mockLookupCard.mockRejectedValue(new Error('offline'));
        const failed = setupZone(ZoneName.EXILE);
        move(failed.result, 'exile');
        await vi.waitFor(() => expect(failed.moveCard).toHaveBeenCalledTimes(1));
        expect(failed.result.current.faceChooser).toBeNull();

        mockLookupCard.mockResolvedValue(BEAR);
        const hidden = setupZone(ZoneName.EXILE, { name: 'Bear', faceDown: true });
        move(hidden.result, 'exile');
        await vi.waitFor(() => expect(hidden.moveCard).toHaveBeenCalledTimes(1));
        expect(hidden.result.current.faceChooser).toBeNull();
      });

      it('asks nothing for several cards, another player’s battlefield or a judge’s move', () => {
        mockLookupCard.mockResolvedValue(BEAR);
        const { result, moveCard } = setupZone(ZoneName.GRAVE);
        move(result, 'graveyard', battlefield(), { cards: [{ id: '5' }, { id: '6' }] });
        move(result, 'graveyard', battlefield(1));
        expect(moveCard).toHaveBeenCalledTimes(2);

        const judge = setupZone(ZoneName.GRAVE, { name: 'Bear' }, (owner) => owner);
        const webClient = mockUseWebClient.mock.results.at(-1)!.value as ReturnType<typeof makeWebClient>;
        move(judge.result, 'graveyard');
        expect(webClient.request.game.moveCard).toHaveBeenCalledTimes(1);
        expect(mockLookupCard).not.toHaveBeenCalled();
      });
    });

    it('plays the front face, once, when the popup is dismissed', async () => {
      mockLookupCard.mockResolvedValue(MDFC);
      const { result, moveCard } = setup(2n);
      result.current.handleDragEnd(drop());
      await vi.waitFor(() => expect(result.current.faceChooser).not.toBeNull());
      const { dismiss } = result.current.faceChooser!;
      act(() => {
        dismiss();
        dismiss();
      });
      expect(moveCard).toHaveBeenCalledTimes(1);
      expect(moveCard.mock.calls[0][0].cardsToMove.card).toEqual([{ cardId: 5 }]);
    });

    it('plays the front face without a popup when the server lacks the capability', async () => {
      mockLookupCard.mockResolvedValue(MDFC);
      const { result, moveCard } = setup(0n);
      result.current.handleDragEnd(drop());
      await vi.waitFor(() => expect(moveCard).toHaveBeenCalledTimes(1));
      expect(result.current.faceChooser).toBeNull();
      expect(moveCard.mock.calls[0][0].cardsToMove.card).toEqual([{ cardId: 5 }]);
    });

    it('plays a one-face card straight away', async () => {
      mockLookupCard.mockResolvedValue({ name: 'Front // Back', layout: 'normal' });
      const { result, moveCard } = setup(2n);
      result.current.handleDragEnd(drop());
      await vi.waitFor(() => expect(moveCard).toHaveBeenCalledTimes(1));
      expect(result.current.faceChooser).toBeNull();
    });
  });

  describe('return value memoization', () => {
    it('keeps the same returned object reference across rerenders with unchanged inputs', () => {
      mockUseWebClient.mockReturnValue(makeWebClient());
      const judgeTarget = () => undefined;
      const cancelPendingArrow = vi.fn();
      const moveCard = vi.fn();
      const { result, rerender } = renderHook(
        ({ gameId }: { gameId: number }) =>
          useGameDnd({ gameId, judgeTarget, cancelPendingArrow, moveCard }),
        { initialProps: { gameId: 42 } },
      );

      const first = result.current;
      rerender({ gameId: 42 });
      expect(result.current).toBe(first);

      rerender({ gameId: 99 });
      expect(result.current).not.toBe(first);
    });
  });
});
