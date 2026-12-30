import type { LandManaIndicator } from '../../ui/SeatCard/manaIndicators';
import type { SagaBadgeState } from '../../ui/SeatCard/sagaRules';
import type { BattlefieldCardViewModel } from '../../ui/PlayerBoard/playerBoard.types';
import { PlayerSeatProvider } from '../../ui/PlayerBoard/PlayerSeatContext';
import type { SeatCardMeta } from '../../ui/PlayerBoard/useSeatCardMetadata';
import { renderWithProviders } from '../../../../../__test-utils__';
import Battlefield from './Battlefield';

interface CapturedCardProps {
  id?: string;
  name: string;
  landMana?: LandManaIndicator | null;
  saga?: SagaBadgeState | null;
}

const cardRenders = vi.hoisted(() => new Map<string, CapturedCardProps[]>());

vi.mock('../../ui/SeatCard/SeatCard', async () => {
  const { memo } = await import('react');
  return {
    default: memo(function MockSeatCard(props: CapturedCardProps) {
      const key = props.id ?? props.name;
      const list = cardRenders.get(key) ?? [];
      list.push(props);
      cardRenders.set(key, list);
      return <div data-testid={`mock-card-${key}`}>{props.name}</div>;
    }),
  };
});

const META = new Map<string, SeatCardMeta>([
  ['Forest', { typeLine: 'Basic Land — Forest' }],
  ['Fable of the Mirror-Breaker', {
    typeLine: 'Enchantment — Saga',
    text: 'I — Create a 2/2 red Goblin Shaman creature token.\nII — Discard up to two cards.\nIII — Exile this Saga.',
  }],
  ['Grizzly Bears', { typeLine: 'Creature — Bear', power: '2', toughness: '2' }],
]);

const noop = () => undefined;
const falseFn = () => false;
const undefFn = () => undefined;
const seatGrid = { battlefield: {} };

function makeCard(id: string, name: string, col: number, extra: Partial<BattlefieldCardViewModel> = {}): BattlefieldCardViewModel {
  return {
    id,
    ownerPlayerId: 1,
    name,
    scryfallId: '',
    slot: { row: 0, col },
    subSlot: 0,
    tapped: false,
    ...extra,
  };
}

function makeSeatValue(
  cards: readonly BattlefieldCardViewModel[],
  overrides: Record<string, unknown> = {},
): Parameters<typeof PlayerSeatProvider>[0]['value'] {
  const landManaContext = {
    cardMetaByName: META,
    ownBattlefield: cards,
    opponentBattlefield: [],
    ownPlayerId: 1,
  };
  return {
    attachExtraSourceIds: [],
    attachPending: null,
    attachPicking: false,
    battlefieldDisplayList: cards,
    battlefieldMenuItems: [],
    cardMetaByName: META,
    handOnTop: false,
    isDragging: falseFn,
    isSelf: true,
    landManaContext,
    lifeControl: undefined,
    menuOwnerId: 1,
    name: 'P1',
    onCardDoubleClick: noop,
    openSeatCardMenu: noop,
    opponentBattlefieldMenuItems: [],
    playerId: 1,
    resolveFaceImageUri: undefFn,
    tokenArtFor: undefFn,
    seatGrid,
    seatId: 1,
    selection: null,
    setSelection: noop,
    activateCard: noop,
    openCardMenuAt: noop,
    moveWithKeyboard: noop,
    startSeatCardDrag: noop,
    tokenMetaByName: new Map(),
    marquee: null,
    flights: [],
    ...overrides,
  } as unknown as Parameters<typeof PlayerSeatProvider>[0]['value'];
}

function renderBattlefield(seat: Parameters<typeof PlayerSeatProvider>[0]['value']) {
  const wrap = (value: Parameters<typeof PlayerSeatProvider>[0]['value']) => (
    <PlayerSeatProvider value={value}>
      <Battlefield />
    </PlayerSeatProvider>
  );
  const view = renderWithProviders(wrap(seat), { gameId: 1 });
  return {
    ...view,
    rerenderSeat: (next: Parameters<typeof PlayerSeatProvider>[0]['value']) => view.rerender(wrap(next)),
  };
}

describe('Battlefield memoization (#850)', () => {
  beforeEach(() => {
    cardRenders.clear();
  });

  it('skips re-rendering cards on unrelated PlayerSeat updates (marquee, flights, menu items)', () => {
    const forest = makeCard('1', 'Forest', 0);
    const saga = makeCard('2', 'Fable of the Mirror-Breaker', 1, { counters: [{ id: 0, value: 1 }] });
    const cards = [forest, saga];
    const initialSeat = makeSeatValue(cards);
    const { rerenderSeat } = renderBattlefield(initialSeat);

    expect(cardRenders.get('1')).toHaveLength(1);
    expect(cardRenders.get('2')).toHaveLength(1);

    // Unrelated high-churn PlayerSeat fields change (marquee drag, draw flights, rebuilt menu items).
    rerenderSeat({
      ...initialSeat,
      marquee: { x1: 0, y1: 0, x2: 100, y2: 100, count: 1 },
      flights: [{ id: 1 }],
      battlefieldMenuItems: [{ label: 'Updated' }],
    } as unknown as Parameters<typeof PlayerSeatProvider>[0]['value']);

    // BattlefieldContent is shielded by BattlefieldSeatContext + React.memo, so no Card re-renders.
    expect(cardRenders.get('1')).toHaveLength(1);
    expect(cardRenders.get('2')).toHaveLength(1);
  });

  it('reuses landMana and saga object references for untouched cards when another permanent updates', () => {
    const forest = makeCard('1', 'Forest', 0);
    const saga = makeCard('2', 'Fable of the Mirror-Breaker', 1, { counters: [{ id: 0, value: 1 }] });
    const bear = makeCard('3', 'Grizzly Bears', 2);
    const seat1 = makeSeatValue([forest, saga, bear]);
    const { rerenderSeat } = renderBattlefield(seat1);

    const firstForestProps = cardRenders.get('1')![0];
    const firstSagaProps = cardRenders.get('2')![0];
    expect(firstForestProps.landMana).toEqual({ colors: ['G'] });
    expect(firstSagaProps.saga).toEqual({ currentLore: 1, finalChapter: 3 });

    // Tapping Grizzly Bears replaces battlefieldDisplayList and landManaContext,
    // but Forest's landMana and Fable's saga badge values are unchanged — reuse prior object references
    // so React.memo(Card) skips re-rendering Forest and Fable.
    const tappedBear = { ...bear, tapped: true };
    const seat2 = makeSeatValue([forest, saga, tappedBear]);
    rerenderSeat(seat2);

    expect(cardRenders.get('1')).toHaveLength(1);
    expect(cardRenders.get('2')).toHaveLength(1);

    // Now advance the Saga's lore counter: Fable updates with a new badge while Forest still keeps its reference.
    const advancedSaga = { ...saga, counters: [{ id: 0, value: 2 }] };
    const seat3 = makeSeatValue([forest, advancedSaga, tappedBear]);
    rerenderSeat(seat3);

    expect(cardRenders.get('1')).toHaveLength(1);
    expect(cardRenders.get('2')).toHaveLength(2);
    expect(cardRenders.get('2')![1].saga).toEqual({ currentLore: 2, finalChapter: 3 });
    expect(cardRenders.get('2')![1].saga).not.toBe(firstSagaProps.saga);

    // Changing Forest's annotation forces Forest to re-render, proving landMana kept the exact same object reference.
    const annotatedForest = { ...forest, annotation: 'note' };
    const seat4 = makeSeatValue([annotatedForest, advancedSaga, tappedBear]);
    rerenderSeat(seat4);

    expect(cardRenders.get('1')).toHaveLength(2);
    expect(cardRenders.get('1')![1].landMana).toBe(firstForestProps.landMana);
  });
});
