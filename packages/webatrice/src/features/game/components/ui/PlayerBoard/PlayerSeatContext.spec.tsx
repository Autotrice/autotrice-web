import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  PlayerSeatProvider,
  useSeatCommandsContext,
  useSeatInteractionContext,
  useSeatMenusContext,
  useSeatZonesContext,
  type SeatCommandsSlice,
  type SeatInteractionSlice,
  type SeatMenusSlice,
  type SeatZonesSlice,
} from './PlayerSeatContext';

type SeatValue = Parameters<typeof PlayerSeatProvider>[0]['value'];

const noop = () => undefined;
const falseFn = () => false;

function makeBaseSeat(overrides: Record<string, unknown> = {}): SeatValue {
  return {
    CARD_H_PX: 100,
    CARD_W_PX: 72,
    battlefieldDisplayList: [],
    battlefieldMenuItems: [],
    canAct: true,
    cardCommands: {},
    cardContextMenu: null,
    cardMetaByName: new Map(),
    cardOps: {},
    closeSeatCardMenu: noop,
    commanderCounters: [],
    counterCommands: {},
    deck: [],
    deckCount: 60,
    deckTopCard: null,
    displayedDeckCount: 60,
    displayedExileCount: 0,
    displayedGraveyardCount: 0,
    draw: noop,
    exileDisplayList: [],
    exileMenuItemsOpponent: [],
    exileMenuItemsSelf: [],
    exileZoneRef: { current: null },
    flights: [],
    flipHandCardBacks: false,
    gameSelection: null,
    graveDisplayList: [],
    graveMenuItemsOpponent: [],
    graveMenuItemsSelf: [],
    graveyardZoneRef: { current: null },
    handCardMenu: null,
    handCount: 7,
    handDisplayList: [],
    handMenuItems: [],
    handOnTop: false,
    handOps: {},
    handPileOptions: { overlapPercent: 0, xSpace: 0 },
    handPlacement: 'inline',
    handRef: { current: null },
    handSize: 7,
    handZoneRef: { current: null },
    horizontalHand: true,
    isActive: false,
    isDragging: falseFn,
    isSelf: true,
    landManaContext: {},
    landSearch: {},
    lastToken: null,
    libraryMenuItems: [],
    libraryZoneRef: { current: null },
    life: 40,
    lifeControl: undefined,
    manaCounters: {},
    manaPoolNotes: [],
    marquee: null,
    menuOwnerId: 1,
    menuShortcut: () => ({ shortcut: '', keyShortcuts: '' }),
    name: 'P1',
    namedCounters: [],
    onCardDoubleClick: noop,
    onPointerDownBox: noop,
    openCounterPrompt: noop,
    openCreateTokenDialog: noop,
    openDrawCardsPrompt: noop,
    openLifePrompt: noop,
    openMoveXFromTopPrompt: noop,
    openSeatCardMenu: noop,
    openTokenCountPrompt: noop,
    openZoneView: noop,
    opponentBattlefieldMenuItems: [],
    pileCardMenu: null,
    playerId: 1,
    relatedViewItemsFor: () => [],
    resolveFaceImageUri: () => undefined,
    revealHandItems: [],
    revealTargets: [],
    seat: { playerId: 1 },
    seatDrag: null,
    seatGrid: { template: {} },
    seatId: 1,
    selection: null,
    setLife: noop,
    setSelection: noop,
    sortHandItems: [],
    stackCardMenu: null,
    stackDisplayList: [],
    stackPileOptions: { overlapPercent: 0, xSpace: 0 },
    stackZoneRef: { current: null },
    startAttach: noop,
    startDrawArrow: noop,
    startPileDrag: noop,
    startSeatCardDrag: noop,
    tapsForManaOnServer: falseFn,
    tokenMetaByName: new Map(),
    zoneCommands: {},
    zoneViewCardMenu: null,
    zones: {},
    ...overrides,
  } as unknown as SeatValue;
}

describe('PlayerSeatContext slices (#850)', () => {
  it('keeps unrelated slice references stable when selection, menus, or board overlays change', () => {
    const commandsSeen: SeatCommandsSlice[] = [];
    const zonesSeen: SeatZonesSlice[] = [];
    const interactionSeen: SeatInteractionSlice[] = [];
    const menusSeen: SeatMenusSlice[] = [];

    function CommandsSpy() {
      commandsSeen.push(useSeatCommandsContext());
      return null;
    }
    function ZonesSpy() {
      zonesSeen.push(useSeatZonesContext());
      return null;
    }
    function InteractionSpy() {
      interactionSeen.push(useSeatInteractionContext());
      return null;
    }
    function MenusSpy() {
      menusSeen.push(useSeatMenusContext());
      return null;
    }

    const wrap = (value: SeatValue) => (
      <PlayerSeatProvider value={value}>
        <CommandsSpy />
        <ZonesSpy />
        <InteractionSpy />
        <MenusSpy />
      </PlayerSeatProvider>
    );

    const initial = makeBaseSeat();
    const { rerender } = render(wrap(initial));

    const firstCommands = commandsSeen[0];
    const firstZones = zonesSeen[0];
    const firstInteraction = interactionSeen[0];
    const firstMenus = menusSeen[0];

    // High-churn PlayerBoard-only fields (marquee, flights) leave every slice untouched.
    rerender(wrap({
      ...initial,
      marquee: { x1: 0, y1: 0, x2: 10, y2: 10, count: 1 },
      flights: [{ id: 1 }],
    } as unknown as SeatValue));

    expect(commandsSeen.at(-1)).toBe(firstCommands);
    expect(zonesSeen.at(-1)).toBe(firstZones);
    expect(interactionSeen.at(-1)).toBe(firstInteraction);
    expect(menusSeen.at(-1)).toBe(firstMenus);

    // Selection update only churns SeatInteractionContext.
    const withSelection = {
      ...initial,
      selection: { zone: 'hand', ids: new Set(['1']) },
    } as unknown as SeatValue;
    rerender(wrap(withSelection));

    expect(commandsSeen.at(-1)).toBe(firstCommands);
    expect(zonesSeen.at(-1)).toBe(firstZones);
    expect(interactionSeen.at(-1)).not.toBe(firstInteraction);
    expect(menusSeen.at(-1)).toBe(firstMenus);

    const afterSelectionInteraction = interactionSeen.at(-1);

    // Rebuilt menu arrays only churn SeatMenusContext.
    const withMenus = {
      ...withSelection,
      battlefieldMenuItems: [{ label: 'New item' }],
    } as unknown as SeatValue;
    rerender(wrap(withMenus));

    expect(commandsSeen.at(-1)).toBe(firstCommands);
    expect(zonesSeen.at(-1)).toBe(firstZones);
    expect(interactionSeen.at(-1)).toBe(afterSelectionInteraction);
    expect(menusSeen.at(-1)).not.toBe(firstMenus);

    const afterMenus = menusSeen.at(-1);

    // Life/zone updates only churn SeatZonesContext.
    rerender(wrap({
      ...withMenus,
      life: 39,
    } as unknown as SeatValue));

    expect(commandsSeen.at(-1)).toBe(firstCommands);
    expect(zonesSeen.at(-1)).not.toBe(firstZones);
    expect(interactionSeen.at(-1)).toBe(afterSelectionInteraction);
    expect(menusSeen.at(-1)).toBe(afterMenus);
  });
});
