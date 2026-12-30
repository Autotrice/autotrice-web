// #851: a right-button arrow drag must not re-render the whole game board on every pointer move. The live
// preview line belongs to the arrow overlay alone; the board re-renders only when the drag starts and ends.
import { act, fireEvent } from '@testing-library/react';
import { makeCard } from '@autotrice/data/testing';
import { ZoneName } from '@autotrice/sockatrice';

import { createMockWebClient, renderWithProviders } from '../../__test-utils__';
import { buildSeatGameState, cardEl } from './__test-utils__/seatFixtures';
import Game from './Game';

const boardRenders = vi.hoisted(() => ({ count: 0 }));

// useGame runs once per render of GameBoard, the root that wraps every game provider.
vi.mock('./hooks/useGame', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./hooks/useGame')>();
  return {
    ...actual,
    useGame: (...args: Parameters<typeof actual.useGame>) => {
      boardRenders.count += 1;
      return actual.useGame(...args);
    },
  };
});

vi.mock('../../hooks/useSettings');

vi.mock('../../services/cards/cardCatalog', () => {
  const unknown = (name: string) => ({ found: false, source: 'unknown', name, printings: [] });
  return {
    lookupCard: vi.fn(async (name: string) => unknown(name)),
    lookupCards: vi.fn(async (inputs: Array<string | { name: string }>) =>
      new Map(inputs.map((i) => {
        const name = typeof i === 'string' ? i : i.name;
        return [name, unknown(name)];
      }))),
    lookupCardsCached: vi.fn(async (names: string[]) => new Map(names.map((n) => [n, unknown(n)]))),
    fetchAllPrintings: vi.fn(async () => []),
  };
});

vi.mock('../../services/dexie/DexieDTOs/CardDTO', () => ({
  CardDTO: { get: vi.fn(async () => ({ tablerow: { value: '1' } })) },
}));

const MOVES = 30;

afterEach(() => {
  delete (document as { elementFromPoint?: unknown }).elementFromPoint;
  vi.restoreAllMocks();
});

function renderBoard() {
  const webClient = createMockWebClient();
  renderWithProviders(<Game />, {
    webClient,
    preloadedState: buildSeatGameState({
      localPlayerId: 1,
      seats: [
        { playerId: 1, table: [makeCard({ id: 10, name: 'Ogre' })] },
        { playerId: 2, table: [makeCard({ id: 20, name: 'Bear' }), makeCard({ id: 21, name: 'Wolf' })] },
      ],
    }),
  });
  return webClient;
}

const previewLine = () => document.querySelector('[data-testid="arrow-preview"]');

// jsdom lays nothing out: give each card its own box so the preview line has a length to draw.
function layOutCards() {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function cardBox(this: Element) {
    const id = Number(this.getAttribute('data-card-id') ?? 0);
    return { left: id * 10, top: id * 10, right: id * 10 + 20, bottom: id * 10 + 30, width: 20, height: 30, x: id * 10, y: id * 10,
      toJSON: () => ({}) } as DOMRect;
  });
}

it('keeps the game board still while the pointer drags an arrow, and only the overlay follows it', () => {
  layOutCards();
  const webClient = renderBoard();
  const bear = cardEl(20, 'battlefield');
  const wolf = cardEl(21, 'battlefield');
  let under: Element = bear;
  Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => under });

  act(() => {
    fireEvent.mouseDown(cardEl(10, 'battlefield'), { button: 2, clientX: 10, clientY: 10 });
  });
  act(() => {
    fireEvent.mouseMove(window, { buttons: 2, clientX: 40, clientY: 40 });
  });
  expect(previewLine()).not.toBeNull();

  const rendersBefore = boardRenders.count;
  const addListener = vi.spyOn(window, 'addEventListener');
  for (let i = 0; i < MOVES; i += 1) {
    // Crosses between two targets too, which changes the hovered target, not only the pointer position.
    under = i % 10 < 5 ? bear : wolf;
    act(() => {
      fireEvent.mouseMove(window, { buttons: 2, clientX: 50 + i, clientY: 50 + i });
    });
  }
  const boardRendersDuringMoves = boardRenders.count - rendersBefore;
  const listenersBound = addListener.mock.calls.filter(([type]) => type === 'mousemove' || type === 'mouseup').length;
  addListener.mockRestore();

  expect(boardRendersDuringMoves).toBe(0);
  expect(listenersBound).toBe(0);
  expect(previewLine()).not.toBeNull();

  under = wolf;
  act(() => {
    fireEvent.mouseUp(window, { button: 2, clientX: 90, clientY: 90 });
  });
  expect(previewLine()).toBeNull();
  expect(webClient.request.game.createArrow).toHaveBeenCalledExactlyOnceWith(
    1,
    expect.objectContaining({
      startPlayerId: 1, startZone: ZoneName.TABLE, startCardId: 10,
      targetPlayerId: 2, targetZone: ZoneName.TABLE, targetCardId: 21,
    }),
  );
});
