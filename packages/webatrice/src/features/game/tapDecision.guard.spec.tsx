// Guard for "same action, same result": tapping an untapped card from every entry point asks the same question on the
// same card and sends the same commands, in every radial activation mode. A row that differs between entry points or
// modes fails here. The one deliberate difference: in left-click mode a plain click on a card
// whose abilities do not tap it opens their pop-out (see ability-clicks.layout.spec.ts).
//
// Structured in two layers for fast CI feedback without multi-minute timeouts:
//   1. Fast unit matrix (<TapDecisionHarness>): exercises the full row × mode × path matrix directly against the real
//      radial/mana/ability/tap hooks in milliseconds.
//   2. Slim <Game /> integration tests: verify all 6 UI entry points (click, doubleClick, contextMenu, shortcut,
//      actionBar, mobileBar) funnel through the shared tap decision path, plus end-to-end keyboard/selection flows.

import { useCallback, useMemo, useRef, useState } from 'react';
import { act, fireEvent, screen, within } from '@testing-library/react';
import { makeCard } from '@autotrice/data/testing';
import { ZoneName } from '@autotrice/sockatrice';
import type { ServerInfo_Card } from '@autotrice/sockatrice/generated';

import { PREFERENCE_DEFAULTS } from '@app/types';
import { usePreference } from '../../hooks/useSettings';
import { lookupCard, lookupCards, lookupCardsCached } from '../../services/cards/catalog/lookup';
import { createMockWebClient, renderWithProviders } from '../../__test-utils__';
import {
  buildSeatGameState,
  cardEl,
  chooseMenuPath,
  openContextMenu,
  type SeatGameSpec,
} from './__test-utils__/seatFixtures';
import type { GameDialogs } from './hooks/useGameDialogs';
import type { SeatSelection } from './hooks/useSeatSelection';
import { GameDialogsProvider } from './components/ui/GameDialogsContext';
import { GameIdProvider } from './components/ui/GameIdContext';
import { GameReadOnlyProvider } from './components/ui/GameReadOnlyContext';
import { useManaCommands } from './components/ui/GameBoardCell/useManaCommands';
import { useCardSupportQuery } from './components/ui/GameBoardCell/useCardSupportCommands';
import type {
  BattlefieldCardViewModel,
  ManaSymbol,
  PlayerCardCommands,
  PlayerCounterCommands,
  PlayerTargetCommands,
  PlayerZoneCommands,
} from './components/ui/PlayerBoard/playerBoard.types';
import { useBattlefieldCardOps } from './components/ui/PlayerBoard/useBattlefieldCardOps';
import { useLandTapMana, type ServerManaCommands } from './components/ui/PlayerBoard/useLandTapMana';
import { useSeatClickToPlay } from './components/ui/PlayerBoard/useSeatClickToPlay';
import type { SeatCardMeta } from './components/ui/PlayerBoard/useSeatCardMetadata';
import { useTapActivatedAbility } from './components/ui/PlayerBoard/useTapActivatedAbility';
import { useAbilityRadialSource } from './components/ui/RadialMenu/abilities/useAbilityRadialSource';
import {
  RadialGestureProvider,
  useRadialGestureContext,
  useRegisterRadialSource,
} from './components/ui/RadialMenu/activation/RadialGestureContext';
import type { RadialCardRef, RadialSource } from './components/ui/RadialMenu/activation/radialSources';
import type { RadialGestures } from './components/ui/RadialMenu/activation/useRadialGestures';
import { createManaRadialSource } from './components/ui/RadialMenu/lands/manaRadialSource';
import { useLandRadialMana } from './components/ui/RadialMenu/lands/useLandRadialMana';
import { type SeatShortcutRegistry } from './components/ui/SeatShortcutsContext';
import abilityText from './components/ui/RadialMenu/abilities/AbilityRadial.i18n.json';
import manaText from './components/ui/RadialMenu/lands/ManaChoice.i18n.json';
import { testI18n } from '../../__test-utils__/renderWithProviders';
import Game from './Game';

const captured = vi.hoisted(() => ({ registry: null as SeatShortcutRegistry | null }));

vi.mock('./components/ui/SeatShortcutsContext', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./components/ui/SeatShortcutsContext')>();
  return {
    ...actual,
    createSeatShortcutRegistry: () => {
      const registry = actual.createSeatShortcutRegistry();
      captured.registry = registry;
      return registry;
    },
  };
});

vi.mock('../../hooks/useSettings');

vi.mock('../../services/cards/catalog/lookup', () => ({
  lookupCard: vi.fn(),
  lookupCards: vi.fn(),
  lookupCardsCached: vi.fn(),
  lookupCardsByIds: vi.fn(async () => new Map()),
  fetchAllPrintings: vi.fn(async () => []),
}));

vi.mock('../../services/dexie/DexieDTOs/CardDTO', () => ({
  CardDTO: { get: vi.fn(async () => ({ tablerow: { value: '1' }, prop: { value: { pt: { value: '2/2' } } } })) },
}));

interface Row {
  name: string;
  typeLine: string;
  text?: string;
  abilities?: Array<{ cost: string; text: string; isManaAbility?: boolean }>;
  /** What the player is asked on the card, before anything is sent (null: nothing, the card taps at once). */
  asks: string[] | null;
  /** The commands sent by the tap alone. */
  sends: string[];
}

const TAP_ASK = ['AbilityRadial.tap', 'AbilityRadial.chip'];

const ROWS: Row[] = [
  { name: 'Hallowed Fountain', asks: ['White', 'Blue'], sends: [], typeLine: 'Land — Plains Island' },
  { name: 'Forest', asks: null, sends: ['tapForMana'], typeLine: 'Basic Land — Forest' },
  {
    name: 'Any Storage', asks: ['White', 'Blue', 'Black', 'Red', 'Green', 'Colorless'], sends: [],
    typeLine: 'Land',
    text: '{T}: Add {C}.\n{T}, Remove X storage counters from Any Storage: Add X mana of any one color.',
  },
  { name: 'Sol Ring', asks: null, sends: ['tapForMana'], typeLine: 'Artifact', text: '{T}: Add {C}{C}.' },
  {
    name: 'Mystic Server', asks: null, sends: ['tapForMana'], typeLine: 'Artifact',
    text: '{T}: Add one mana of any type that a land you control could produce.',
  },
  { name: 'Ashnod\'s Altar', asks: null, sends: ['tapForMana'], typeLine: 'Artifact', text: 'Sacrifice a creature: Add {C}{C}.' },
  {
    name: 'Prodigal Pyromancer', asks: TAP_ASK, sends: [],
    typeLine: 'Creature — Human Wizard',
    text: '{T}: Deal 1 damage to any target.',
    abilities: [{ cost: 'T', text: 'Deal 1 damage to any target.' }],
  },
  {
    // Its one mana is no choice of its own, but the pop-out its other ability opens says what the tap gives.
    name: 'Utility Land', asks: ['AbilityRadial.tapForMana', 'AbilityRadial.chip'], sends: [],
    typeLine: 'Land',
    text: '{T}: Add {C}.\n{T}: Draw a card.',
    abilities: [{ cost: 'T', text: 'Draw a card.' }],
  },
  { name: 'Grizzly Bears', asks: null, sends: ['setCardAttr'], typeLine: 'Creature — Bear', text: '' },
  {
    // The ability that costs mana is a choice of its own beside the free one (#872).
    name: 'Rugged Prairie', asks: ['AbilityRadial.tapForMana', 'AbilityRadial.chip'], sends: [],
    typeLine: 'Land',
    text: '{T}: Add {C}.\n{R/W}, {T}: Add {R}{R}, {R}{W}, or {W}{W}.',
    abilities: [
      { cost: 'T', text: 'Add {C}.', isManaAbility: true },
      { cost: 'RW T', text: 'Add {R}{R}, {R}{W}, or {W}{W}.', isManaAbility: true },
    ],
  },
];

const ALTAR_TWO: Row = {
  name: 'Phyrexian Altar', typeLine: 'Artifact', text: 'Sacrifice a creature: Add one mana of any color.',
  asks: null, sends: ['tapForMana'],
};

/** Its only ability does not tap it, so tapping it is no choice. */
const PETAL: Row = {
  name: 'Lotus Petal', typeLine: 'Artifact', text: '{2}: Draw a card.', asks: null, sends: ['setCardAttr'],
};

const PINGER_TWO: Row = {
  name: 'Prodigal Sorcerer', typeLine: 'Creature — Human Wizard', text: '{T}: Deal 1 damage to any target.',
  abilities: [{ cost: 'T', text: 'Deal 1 damage to any target.' }], asks: TAP_ASK, sends: [],
};

const ALL_ROWS: Row[] = [...ROWS, ALTAR_TWO, PINGER_TWO, PETAL];

const MODES = ['leftClick', 'rightDrag', 'middleDrag', 'off'] as const;
type Mode = (typeof MODES)[number];

type Entry = 'click' | 'shortcut' | 'contextMenu' | 'actionBar' | 'mobileBar' | 'doubleClick';
const ENTRIES: Entry[] = ['click', 'doubleClick', 'contextMenu', 'shortcut', 'actionBar', 'mobileBar'];

const CARD_ID = 10;

/** A touch device: the selection bar at the bottom replaces the desktop action bar. */
function stubCoarsePointer() {
  const original = window.matchMedia;
  window.matchMedia = ((query: string) => ({
    media: query,
    matches: query === '(pointer: coarse)',
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
  })) as unknown as typeof window.matchMedia;
  return () => {
    window.matchMedia = original;
  };
}

/** The bar's Tap button: the desktop bar's, or on a touch device the selection bar's. */
function barTapButton(entry: Entry) {
  const name = entry === 'mobileBar' ? 'MobileSelectionActionBar.tap' : 'PermanentActionBar.tap';
  return within(screen.getByRole('toolbar')).getByRole('button', { name });
}

/** The game's card automation setting for the rows under test. */
let automation = true;

/** The opponent's permanents. */
let opponentTable: ServerInfo_Card[] = [];

function spec(...rows: Row[]): SeatGameSpec {
  return {
    localPlayerId: 1,
    automateCardEffects: automation,
    server31: true,
    seats: [
      { playerId: 1, table: rows.map((row, index) => makeCard({ id: CARD_ID + index, name: row.name, x: index, y: 0 })), deckCount: 40 },
      { playerId: 2, table: opponentTable, handCount: 5, deckCount: 33 },
    ],
  };
}

function setPrefs(mode: Mode, doubleClickToPlay: boolean) {
  vi.mocked(usePreference).mockImplementation(((key: keyof typeof PREFERENCE_DEFAULTS) => {
    if (key === 'radialActivationMode') {
      return mode;
    }
    if (key === 'doubleClickToPlay') {
      return doubleClickToPlay;
    }
    return PREFERENCE_DEFAULTS[key];
  }) as typeof usePreference);
}

/** Flush queued promises and React effects without macrotask `setTimeout(0)` sleep loops. */
async function flush() {
  for (let i = 0; i < 3; i++) {
    await act(async () => {
      await Promise.resolve();
    });
  }
}

function select(el: Element) {
  act(() => {
    fireEvent.pointerDown(el, { button: 0, clientX: 50, clientY: 50 });
  });
  act(() => {
    fireEvent.pointerUp(window, { button: 0, clientX: 50, clientY: 50, ctrlKey: true });
  });
}

function plainClick(el: Element) {
  act(() => {
    fireEvent.pointerDown(el, { button: 0, clientX: 50, clientY: 50 });
  });
  act(() => {
    fireEvent.pointerUp(window, { button: 0, clientX: 50, clientY: 50 });
  });
}

function sent(game: ReturnType<typeof createMockWebClient>['request']['game']) {
  return Object.entries(game)
    .filter(([method]) => !['queryValidTargets', 'queryCardSupport'].includes(method))
    .flatMap(([method, fn]) =>
      vi.isMockFunction(fn)
        ? fn.mock.calls.map(([, params], index) => ({ order: fn.mock.invocationCallOrder[index], call: [method, params] }))
        : [])
    .sort((a, b) => a.order - b.order)
    .map(({ call }) => call);
}

/** What the player is asked on the card: the menu's options (null when none is open). */
function question(): string[] | null {
  const menu = screen.queryByRole('menu');
  if (!menu) {
    return null;
  }
  return screen.queryAllByRole('menuitem').map((item) => item.getAttribute('aria-label') ?? item.textContent ?? '');
}

function configureMocks(webClient: ReturnType<typeof createMockWebClient>) {
  const lookup = async (inputs: Array<string | { name: string }>) =>
    new Map(inputs.map((i) => {
      const name = typeof i === 'string' ? i : i.name;
      const r = ALL_ROWS.find((x) => x.name === name);
      return [name, r
        ? { found: true, source: 'scryfall', name, typeLine: r.typeLine, text: r.text, printings: [] }
        : { found: false, source: 'unknown', name, printings: [] }];
    }));
  vi.mocked(lookupCards).mockImplementation(lookup as never);
  vi.mocked(lookupCard).mockImplementation((async (name: string) => (await lookup([name])).get(name)) as never);
  vi.mocked(lookupCardsCached).mockImplementation(lookup as never);
  vi.mocked(webClient.request.game.queryCardSupport).mockImplementation((async (_id: number, args: { cardName: string }) => {
    const found = ALL_ROWS.find((x) => x.name === args.cardName);
    return {
      status: 'automated',
      reasons: [],
      summary: '',
      faceNames: [],
      altCosts: [],
      abilities: (found?.abilities ?? []).map((a, index) => ({
        index, text: a.text, cost: a.cost, isManaAbility: a.isManaAbility ?? false, isCycling: false,
        zone: 'table', abilityKey: '', automated: true, reason: '',
      })),
    };
  }) as never);
}

function preloadedStateFor(tapped: boolean, ...rows: Row[]) {
  const preloadedState = buildSeatGameState(spec(...rows));
  preloadedState.games!.games![1]!.info.rulesCapabilities = 1n << 10n;
  if (tapped) {
    const card = preloadedState.games!.games![1]!.players![1]!.zones!.table!.byId![CARD_ID];
    if (card) {
      card.tapped = true;
    }
  }
  return preloadedState;
}

// ---------------------------------------------------------------------------------------------------------------------
// Part 1: Fast unit harness exercising the real tap decision hooks without mounting the full <Game /> tree.
// ---------------------------------------------------------------------------------------------------------------------

type UnitPath = 'click' | 'doubleClick' | 'toggleTapped';

interface HarnessHandle {
  trigger: (path: UnitPath, cardId?: number) => void;
  openRequiredOn: (cardId: number, caption: string) => void;
}

const HARNESS_MANA_COUNTERS: Partial<Record<ManaSymbol, { id: number; count: number }>> = {
  W: { id: 1, count: 0 },
  U: { id: 2, count: 0 },
  B: { id: 3, count: 0 },
  R: { id: 4, count: 0 },
  G: { id: 5, count: 0 },
  C: { id: 6, count: 0 },
};

const NOOP_PROMPTS = {
  openAnnotationPrompt: () => undefined,
  openPTPrompt: () => undefined,
  openCardCounterPrompt: () => undefined,
  openAddCountersPrompt: () => undefined,
  openMoveXFromTopPrompt: () => undefined,
  openTokenCountPrompt: () => undefined,
};

const NOOP_ZONE_COMMANDS: PlayerZoneCommands = {
  move: () => undefined,
  moveCards: () => undefined,
  draw: () => undefined,
  undoDraw: () => undefined,
  mulligan: () => undefined,
  shuffleLibrary: () => undefined,
  reveal: () => undefined,
  lendLibrary: () => undefined,
  setAlwaysRevealTopCard: () => undefined,
  setAlwaysLookAtTopCard: () => undefined,
};

const NOOP_TARGET_COMMANDS: PlayerTargetCommands = {
  createArrow: () => undefined,
  playAndCreateArrow: () => undefined,
  attach: () => undefined,
  unattach: () => undefined,
  deleteArrow: () => undefined,
  clearOwnArrows: () => undefined,
};

function TapDecisionInner({
  rows,
  automated,
  bridge,
  handleRef,
  onWire,
}: {
  rows: readonly Row[];
  automated: boolean;
  bridge: React.MutableRefObject<RadialGestures | null>;
  handleRef: React.MutableRefObject<HarnessHandle | null>;
  onWire: (cmd: string) => void;
}) {
  const playerId = 1;
  const gameId = 1;
  const battlefield = useMemo<BattlefieldCardViewModel[]>(
    () => rows.map((row, index) => ({
      id: String(CARD_ID + index),
      name: row.name,
      scryfallId: '',
      ownerPlayerId: playerId,
      tapped: false,
      faceDown: false,
      slot: { row: 0, col: index },
      subSlot: 0,
    })),
    [rows],
  );
  const [cardMetaByName, setCardMetaByName] = useState<Map<string, SeatCardMeta>>(
    () => new Map(rows.map((r) => [r.name, { typeLine: r.typeLine, text: r.text }])),
  );
  const [selection, setSelection] = useState<SeatSelection | null>(null);

  const cardCommands = useMemo<PlayerCardCommands>(() => ({
    setTapped: () => onWire('setCardAttr'),
    untapAll: () => undefined,
    flip: () => undefined,
    setDoesntUntap: () => undefined,
    setPhasedOut: () => undefined,
    clone: () => undefined,
    setPT: () => undefined,
    setAnnotation: () => undefined,
    setDamage: () => undefined,
    resolve: () => undefined,
    undoResolve: () => undefined,
    createToken: () => undefined,
  }), [onWire]);

  const counterCommands = useMemo<PlayerCounterCommands>(() => ({
    increment: () => onWire('incCounter'),
    set: () => undefined,
    setCardCounters: () => undefined,
    flipCoin: () => undefined,
  }), [onWire]);

  const manaCommands = useManaCommands(gameId);
  const queryCardSupport = useCardSupportQuery();

  const landManaContext = useMemo(
    () => ({
      cardMetaByName,
      ownBattlefield: battlefield,
      opponentBattlefield: [],
      commanderColorIdentity: [],
      ownPlayerId: playerId,
    }),
    [cardMetaByName, battlefield],
  );

  const serverMana = useMemo<ServerManaCommands | null>(
    () => (automated && manaCommands
      ? { ...manaCommands, tapByHand: (cardIds) => cardCommands.setTapped(cardIds, true) }
      : null),
    [automated, manaCommands, cardCommands],
  );

  const { onTapCards: onLandTapCards, tapForPick, tapForChoice, tapServerMana, paidManaApart, listsPaidMana, lastServerMana, undoServerMana,
    pendingManaChoiceCount } =
    useLandTapMana({
      isSelf: true,
      manaCounters: HARNESS_MANA_COUNTERS,
      counterCommands,
      landManaContext,
      serverMana,
      listsAbilities: true,
      battlefield,
    });

  const { onTapCards: onTapActivatedAbilityCards } = useTapActivatedAbility({
    isSelf: true,
    enabled: automated,
    gameId,
    queryCardSupport,
    activateAbilityCommands: undefined,
  });

  const radialGestures = useRadialGestureContext();

  const onTapCards = useCallback(
    (tappedCards: readonly BattlefieldCardViewModel[]): readonly string[] => {
      const tapPlain = (cards: readonly BattlefieldCardViewModel[]) => onLandTapCards(cards);
      if (radialGestures?.isMenuTap()) {
        return tapPlain(tappedCards);
      }
      const [only] = tappedCards;
      const id = only ? Number(only.id) : NaN;
      if (radialGestures && tappedCards.length === 1 && Number.isFinite(id) && !only.tapped && !only.faceDown) {
        const tapNow = () => {
          const handled = new Set(tapPlain([only]));
          if (!handled.has(only.id)) {
            cardCommands.setTapped([id], true);
          }
        };
        if (radialGestures.requestTap({ playerId, zone: ZoneName.TABLE, cardId: id }, tapNow)) {
          return [only.id];
        }
      }
      const byServer = onLandTapCards(tappedCards);
      onTapActivatedAbilityCards(tappedCards, new Set(byServer));
      return byServer;
    },
    [onLandTapCards, onTapActivatedAbilityCards, radialGestures, cardCommands],
  );

  const onUntapCards = useCallback(
    (untappedCards: readonly BattlefieldCardViewModel[]) => {
      if (!radialGestures) {
        return;
      }
      for (const c of untappedCards) {
        const id = Number(c.id);
        if (Number.isFinite(id)) {
          radialGestures.closeOwnMenu({ playerId, zone: ZoneName.TABLE, cardId: id });
        }
      }
    },
    [radialGestures],
  );

  const tapLandsByHand = useCallback((cardIds: number[]) => cardCommands.setTapped(cardIds, true), [cardCommands]);
  const othersSelectedWith = useCallback(() => [], []);

  const landRadialMana = useLandRadialMana({
    canAct: true,
    manaChoicePending: pendingManaChoiceCount > 0,
    landManaContext,
    paidManaApart,
    tapForPick,
    tapForChoice,
    tapByHand: tapLandsByHand,
    othersSelectedWith,
  });

  const landRadialSource = useMemo<RadialSource>(() => createManaRadialSource({
    cardFor: (ref: RadialCardRef) => (ref.zone === ZoneName.TABLE && ref.playerId === playerId
      ? battlefield.find((c) => Number(c.id) === ref.cardId)
      : undefined),
    landRadialMana,
    lastServerMana,
    undoServerMana,
    canUndo: true,
    t: ((key: string) => key) as never,
  }), [battlefield, landRadialMana, lastServerMana, undoServerMana]);
  useRegisterRadialSource(landRadialSource);

  const toggleTappedRef = useRef<((card: BattlefieldCardViewModel) => void) | null>(null);
  const onAbilityToggleTapped = useCallback((card: BattlefieldCardViewModel) => toggleTappedRef.current?.(card), []);
  const soleManaOf = useCallback((card: BattlefieldCardViewModel) => landRadialMana.sole(card), [landRadialMana]);

  useAbilityRadialSource({
    playerId,
    enabled: true,
    battlefield,
    cardMetaByName,
    onToggleTapped: onAbilityToggleTapped,
    soleManaOf,
    onTapForMana: tapServerMana,
    listsPaidMana,
  });

  const { onCardClick, onCardDoubleClick, toggleTapped } = useSeatClickToPlay({
    playerId,
    canAct: true,
    selection,
    handDisplayList: [],
    stackDisplayList: [],
    battlefieldDisplayList: battlefield,
    cardMetaByName,
    setCardMetaByName,
    zoneCommands: NOOP_ZONE_COMMANDS,
    cardCommands,
    onTapCards,
  });
  toggleTappedRef.current = toggleTapped;

  const emptyTokens = useMemo(() => new Map(), []);
  const cardOps = useBattlefieldCardOps({
    playerId,
    cards: battlefield,
    selection,
    setSelection,
    cardMetaByName,
    tokenMetaByName: emptyTokens,
    deckCount: 40,
    lifeControl: undefined,
    cardCommands,
    counterCommands,
    targetCommands: NOOP_TARGET_COMMANDS,
    zoneCommands: NOOP_ZONE_COMMANDS,
    prompts: NOOP_PROMPTS,
    setLastToken: () => undefined,
    startAttach: () => undefined,
    startArrow: () => undefined,
    onTapCards,
    onUntapCards,
  });

  handleRef.current = {
    trigger: (path, cardId = CARD_ID) => {
      const card = battlefield.find((c) => Number(c.id) === cardId)!;
      const el = document.querySelector(`[data-card-id="${cardId}"][data-card-owner="1"][data-card-zone="table"]`)!;
      if (path === 'click') {
        fireEvent.pointerDown(el, { button: 0, clientX: 50, clientY: 50 });
        onCardClick(
          'battlefield',
          card,
          { shiftKey: false, altKey: false, ctrlKey: false, metaKey: false, target: el, clientX: 50, clientY: 50 } as never,
          null,
        );
      } else if (path === 'doubleClick') {
        fireEvent.pointerDown(el, { button: 0, clientX: 50, clientY: 50 });
        onCardClick(
          'battlefield',
          card,
          { shiftKey: false, altKey: false, ctrlKey: false, metaKey: false, target: el, clientX: 50, clientY: 50 } as never,
          null,
        );
        onCardDoubleClick(
          'battlefield',
          card,
          { shiftKey: false, altKey: false, ctrlKey: false, metaKey: false, target: el, clientX: 50, clientY: 50 } as never,
        );
      } else {
        cardOps.forCard(card.id)!.toggleTapped();
      }
    },
    openRequiredOn: (cardId, caption) => {
      bridge.current!.controller.open(
        { playerId, zone: ZoneName.TABLE, cardId },
        { left: 20, top: 20, width: 60, height: 80 },
        {
          pointer: { x: 50, y: 60 },
          takeFocus: true,
          required: true,
          initial: {
            caption,
            options: [{ id: 'skip', label: 'Skip', icon: null, chip: true }],
          },
        },
      );
    },
  };

  return (
    <div>
      {battlefield.map((card) => (
        <div
          key={card.id}
          data-card=""
          data-card-id={card.id}
          data-card-owner={String(playerId)}
          data-card-zone={ZoneName.TABLE}
        >
          {card.name}
        </div>
      ))}
    </div>
  );
}

const STUB_DIALOGS = { openPrompt: () => undefined } as unknown as GameDialogs;

function mountUnitHarness(mode: Mode, doubleClickToPlay: boolean, automated: boolean, ...rows: Row[]) {
  setPrefs(mode, doubleClickToPlay);
  automation = automated;
  const webClient = createMockWebClient();
  configureMocks(webClient);
  const localWire: string[] = [];
  const onWire = (cmd: string) => localWire.push(cmd);
  const bridge: React.MutableRefObject<RadialGestures | null> = { current: null };
  const handleRef: React.MutableRefObject<HarnessHandle | null> = { current: null };
  const preloadedState = preloadedStateFor(false, ...rows);

  const utils = renderWithProviders(
    <GameIdProvider value={1}>
      <GameReadOnlyProvider value={false}>
        <GameDialogsProvider value={STUB_DIALOGS}>
          <RadialGestureProvider enabled blocked={false} bridge={bridge}>
            <TapDecisionInner rows={rows} automated={automated} bridge={bridge} handleRef={handleRef} onWire={onWire} />
          </RadialGestureProvider>
        </GameDialogsProvider>
      </GameReadOnlyProvider>
    </GameIdProvider>,
    { preloadedState, webClient },
  );

  const allWire = () => [
    ...localWire,
    ...sent(webClient.request.game).map((c) => c[0] as string),
  ];

  return { webClient, utils, handleRef, allWire, localWire };
}

// ---------------------------------------------------------------------------------------------------------------------
// Part 2: <Game /> integration helpers (fast microtask flush, zero multi-minute timeouts).
// ---------------------------------------------------------------------------------------------------------------------

async function mountGame(mode: Mode, doubleClickToPlay: boolean, ...rows: Row[]) {
  return mountGameWithTapped(mode, doubleClickToPlay, false, ...rows);
}

async function mountGameWithTapped(mode: Mode, doubleClickToPlay: boolean, tapped: boolean, ...rows: Row[]) {
  setPrefs(mode, doubleClickToPlay);
  const webClient = createMockWebClient();
  configureMocks(webClient);
  const preloadedState = preloadedStateFor(tapped, ...rows);
  const utils = renderWithProviders(<Game />, { preloadedState, webClient });
  await flush();
  return { webClient, utils };
}

function tapCardBy(entry: Entry, cardId = CARD_ID) {
  const el = cardEl(cardId, 'battlefield');
  if (entry === 'click') {
    plainClick(el);
  } else if (entry === 'doubleClick') {
    plainClick(el);
    act(() => {
      fireEvent.doubleClick(el, { clientX: 50, clientY: 50 });
    });
  } else if (entry === 'contextMenu') {
    openContextMenu(el);
    chooseMenuPath('Tap / Untap');
  } else if (entry === 'shortcut') {
    select(el);
    act(() => {
      captured.registry!.run('game.tapCard');
    });
  } else {
    select(el);
    act(() => {
      fireEvent.click(barTapButton(entry));
    });
  }
}

async function runInGame(row: Row, mode: Mode, entry: Entry, after?: () => Promise<void> | void) {
  const restoreMedia = entry === 'mobileBar' ? stubCoarsePointer() : null;
  try {
    const { webClient, utils } = await mountGame(mode, entry !== 'click', row);
    tapCardBy(entry);
    await flush();
    await after?.();
    const outcome = { question: question(), wire: sent(webClient.request.game) };
    utils.unmount();
    return outcome;
  } finally {
    restoreMedia?.();
  }
}

afterEach(() => {
  automation = true;
  captured.registry = null;
  vi.mocked(usePreference).mockImplementation(
    ((key: keyof typeof PREFERENCE_DEFAULTS) => PREFERENCE_DEFAULTS[key]) as typeof usePreference,
  );
});

// =====================================================================================================================
// Fast unit matrix: full row × mode × path coverage in milliseconds
// =====================================================================================================================

describe('tap decision unit matrix (all rows × all activation modes × all tap paths)', () => {
  const UNIT_PATHS: UnitPath[] = ['click', 'doubleClick', 'toggleTapped'];

  for (const row of ROWS) {
    it(`${row.name}: identical question and commands across every mode and tap path`, async () => {
      for (const mode of MODES) {
        for (const path of UNIT_PATHS) {
          const { utils, handleRef, allWire } = mountUnitHarness(mode, path !== 'click', true, row);
          act(() => handleRef.current!.trigger(path));
          await flush();
          expect({ row: row.name, mode, path, question: question(), wire: allWire() }).toEqual({
            row: row.name, mode, path, question: row.asks, wire: row.sends,
          });
          utils.unmount();
        }
      }
    });
  }

  it('a card whose only ability does not tap it taps once and asks nothing across all modes, before and after server answer', async () => {
    for (const mode of MODES) {
      for (const path of ['doubleClick', 'toggleTapped'] as UnitPath[]) {
        const { webClient, utils, handleRef, allWire } = mountUnitHarness(mode, true, true, PETAL);
        const answers: Array<(support: unknown) => void> = [];
        vi.mocked(webClient.request.game.queryCardSupport).mockImplementation((() =>
          new Promise((resolve) => answers.push(resolve))) as never);
        act(() => handleRef.current!.trigger(path));
        await flush();
        expect({ mode, path, question: question(), wire: allWire() }).toEqual({
          mode, path, question: null, wire: ['setCardAttr'],
        });
        expect(answers.length).toBeGreaterThan(0);
        act(() => answers.forEach((answer) => answer({
          status: 'automated', reasons: [], summary: '', faceNames: [], altCosts: [],
          abilities: [{
            index: 0, text: 'Draw a card.', cost: '2', isManaAbility: false, isCycling: false,
            zone: 'table', abilityKey: '', automated: true, reason: '',
          }],
        })));
        await flush();
        expect({ mode, path, question: question(), wire: allWire() }).toEqual({
          mode, path, question: null, wire: ['setCardAttr'],
        });
        utils.unmount();
      }
    }
  });

  it('with card automation off, every mode and tap path matches click (and picks White before tapping)', async () => {
    const offRows: Array<{ row: Row; asks: string[] | null; wire: string[] }> = [
      { row: ROWS[0], asks: ['White', 'Blue'], wire: [] },
      { row: ROWS[1], asks: null, wire: ['incCounter', 'setCardAttr'] },
      { row: ROWS[8], asks: null, wire: ['setCardAttr'] },
    ];
    for (const { row, asks, wire } of offRows) {
      for (const mode of ['leftClick', 'rightDrag'] as const) {
        for (const path of UNIT_PATHS) {
          const { utils, handleRef, allWire } = mountUnitHarness(mode, path !== 'click', false, row);
          act(() => handleRef.current!.trigger(path));
          await flush();
          expect({ row: row.name, mode, path, question: question(), wire: allWire() }).toEqual({
            row: row.name, mode, path, question: asks, wire,
          });
          if (asks) {
            act(() => {
              fireEvent.click(screen.getByRole('menuitem', { name: 'White' }));
            });
            await flush();
            expect({ row: row.name, mode, path, wire: allWire() }).toEqual({
              row: row.name, mode, path, wire: ['incCounter', 'setCardAttr'],
            });
          }
          utils.unmount();
        }
      }
    }
  });

  it('a permanent with nothing to choose never flashes any menu (not even loading) across modes', async () => {
    for (const row of [ROWS[8], ROWS[1], ROWS[3]]) {
      for (const mode of ['leftClick', 'rightDrag'] as const) {
        for (const path of ['click', 'toggleTapped'] as UnitPath[]) {
          const { utils, handleRef, allWire } = mountUnitHarness(mode, path !== 'click', true, row);
          const seen: Array<string | null> = [];
          const observer = new MutationObserver(() => {
            seen.push(screen.queryByRole('menu')?.textContent ?? null);
          });
          observer.observe(document.body, { childList: true, subtree: true });
          act(() => handleRef.current!.trigger(path));
          expect(screen.queryByRole('menu')).toBeNull();
          await flush();
          observer.disconnect();
          expect({ row: row.name, mode, path, menus: seen.filter((text) => text !== null) }).toEqual({
            row: row.name, mode, path, menus: [],
          });
          expect(allWire().length).toBeGreaterThan(0);
          utils.unmount();
        }
      }
    }
  });

  it('when a required question is open, choice cards stay blocked while no-choice cards still tap across all modes', async () => {
    const choiceRow = ROWS[6];
    const bearsRow = ROWS[8];
    for (const mode of MODES) {
      for (const path of ['click', 'toggleTapped'] as UnitPath[]) {
        const { utils, handleRef, allWire } = mountUnitHarness(mode, path !== 'click', true, ROWS[5], choiceRow, bearsRow);
        act(() => handleRef.current!.openRequiredOn(CARD_ID, 'Ashnod\'s Altar'));
        await flush();
        expect(screen.getAllByTestId('radial-menu-step-caption').at(-1)!).toHaveTextContent('Ashnod\'s Altar');

        // Card with a choice sends nothing and keeps the required question open.
        act(() => handleRef.current!.trigger(path, CARD_ID + 1));
        await flush();
        expect({ mode, path, afterChoice: allWire() }).toEqual({ mode, path, afterChoice: [] });
        expect(screen.getAllByTestId('radial-menu-step-caption').at(-1)!).toHaveTextContent('Ashnod\'s Altar');

        // Card with nothing to choose still taps while the required question stays open.
        act(() => handleRef.current!.trigger(path, CARD_ID + 2));
        await flush();
        expect({ mode, path, afterBears: allWire() }).toEqual({ mode, path, afterBears: ['setCardAttr'] });
        expect(screen.getAllByTestId('radial-menu-step-caption').at(-1)!).toHaveTextContent('Ashnod\'s Altar');

        utils.unmount();
      }
    }
  });
});

// =====================================================================================================================
// Slim <Game /> integration tests: every UI entry point & end-to-end interaction
// =====================================================================================================================

describe('all 6 UI entry points funnel through the shared tap decision path in <Game />', () => {
  // Representative board covering every decision branch: dual land, basic land, tap ability, vanilla, non-tap ability.
  const BOARD_ROWS = [ROWS[0], ROWS[1], ROWS[6], ROWS[8], PETAL];

  for (const entry of ENTRIES) {
    it(`${entry}: matches the shared tap decision for every card archetype with no loading menu flash`, async () => {
      const restore = entry === 'mobileBar' ? stubCoarsePointer() : null;
      try {
        const { webClient, utils } = await mountGame('leftClick', entry !== 'click', ...BOARD_ROWS);
        const game = webClient.request.game;
        const clearSelection = (cardId: number) => {
          if (entry === 'shortcut' || entry === 'actionBar' || entry === 'mobileBar') {
            select(cardEl(cardId, 'battlefield'));
          }
        };

        // 1. Basic land (Forest, id 11): taps directly via tapForMana, never flashes any menu.
        const seenForest: Array<string | null> = [];
        const forestObs = new MutationObserver(() => seenForest.push(screen.queryByRole('menu')?.textContent ?? null));
        forestObs.observe(document.body, { childList: true, subtree: true });
        tapCardBy(entry, CARD_ID + 1);
        expect(screen.queryByRole('menu')).toBeNull();
        await flush();
        forestObs.disconnect();
        expect(seenForest.filter((text) => text !== null && !/Tap \/ Untap/.test(text))).toEqual([]);
        expect(sent(game).map((c) => c[0])).toEqual(['tapForMana']);
        clearSelection(CARD_ID + 1);

        // 2. Vanilla creature (Grizzly Bears, id 13): taps directly via setCardAttr, never flashes any menu.
        const beforeBears = sent(game).length;
        const seenBears: Array<string | null> = [];
        const bearsObs = new MutationObserver(() => seenBears.push(screen.queryByRole('menu')?.textContent ?? null));
        bearsObs.observe(document.body, { childList: true, subtree: true });
        tapCardBy(entry, CARD_ID + 3);
        expect(screen.queryByRole('menu')).toBeNull();
        await flush();
        bearsObs.disconnect();
        expect(seenBears.filter((text) => text !== null && !/Tap \/ Untap/.test(text))).toEqual([]);
        expect(sent(game).slice(beforeBears).map((c) => c[0])).toEqual(['setCardAttr']);
        clearSelection(CARD_ID + 3);

        // 3. Dual land (Hallowed Fountain, id 10): asks White/Blue, sends nothing, Escape cancels cleanly.
        const beforeDual = sent(game).length;
        tapCardBy(entry, CARD_ID);
        await flush();
        expect(question()).toEqual(['White', 'Blue']);
        expect(sent(game).slice(beforeDual)).toEqual([]);
        act(() => {
          fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
        });
        await flush();
        expect(question()).toBeNull();
        expect(sent(game).slice(beforeDual)).toEqual([]);
        clearSelection(CARD_ID);

        // 4. Tap-ability creature (Prodigal Pyromancer, id 12): asks TAP_ASK, sends nothing.
        const beforePinger = sent(game).length;
        tapCardBy(entry, CARD_ID + 2);
        await flush();
        expect(question()).toEqual(TAP_ASK);
        expect(sent(game).slice(beforePinger)).toEqual([]);
        act(() => {
          fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
        });
        await flush();
        clearSelection(CARD_ID + 2);

        // 5. Non-tap ability artifact (Lotus Petal, id 14): non-click entries tap at once with no menu.
        if (entry !== 'click') {
          const beforePetal = sent(game).length;
          tapCardBy(entry, CARD_ID + 4);
          await flush();
          expect(question()).toBeNull();
          expect(sent(game).slice(beforePetal).map((c) => c[0])).toEqual(['setCardAttr']);
        }

        utils.unmount();
      } finally {
        restore?.();
      }
    });
  }
});

describe('a tap by shortcut while the click\'s own pop-out is open on the card', () => {
  for (const doubleClickToPlay of [true, false]) {
    it(`closes the pop-out and taps once, whatever the server answers (double-click to play ${doubleClickToPlay})`, async () => {
      const { webClient, utils } = await mountGame('leftClick', doubleClickToPlay, PETAL);
      const answers: Array<(support: unknown) => void> = [];
      vi.mocked(webClient.request.game.queryCardSupport).mockImplementation((() =>
        new Promise((resolve) => answers.push(resolve))) as never);
      plainClick(cardEl(CARD_ID, 'battlefield'));
      await flush();
      expect(question()).not.toBeNull();
      act(() => {
        captured.registry!.run('game.tapCard');
      });
      await flush();
      expect(question()).toBeNull();
      act(() => answers.forEach((answer) => answer({
        status: 'automated', reasons: [], summary: '', faceNames: [], altCosts: [], abilities: [],
      })));
      await flush();
      expect(question()).toBeNull();
      expect(sent(webClient.request.game).map((c) => c[0])).toEqual(['setCardAttr']);
      utils.unmount();
    });
  }
});

describe('untapping by shortcut while the click\'s own pop-out is open on a tapped card', () => {
  for (const doubleClickToPlay of [true, false]) {
    it(`closes the pop-out and untaps once, whatever the server answers (double-click to play ${doubleClickToPlay})`, async () => {
      const { webClient, utils } = await mountGameWithTapped('leftClick', doubleClickToPlay, true, PETAL);
      const answers: Array<(support: unknown) => void> = [];
      vi.mocked(webClient.request.game.queryCardSupport).mockImplementation((() =>
        new Promise((resolve) => answers.push(resolve))) as never);

      plainClick(cardEl(CARD_ID, 'battlefield'));
      await flush();
      expect(question()).not.toBeNull();

      act(() => {
        captured.registry!.run('game.tapCard');
      });
      await flush();
      expect(question()).toBeNull();

      act(() => answers.forEach((answer) => answer({
        status: 'automated', reasons: [], summary: '', faceNames: [], altCosts: [], abilities: [],
      })));
      await flush();
      expect(question()).toBeNull();

      // The shortcut should have sent setCardAttr exactly once (to untap), and NOT re-tapped.
      const calls = sent(webClient.request.game).filter((c) => c[0] === 'setCardAttr');
      expect(calls.length).toBe(1);

      utils.unmount();
    });
  }
});

describe('with card automation off in <Game />, every entry point asks before tapping', () => {
  it('taps for the picked colour only after the pick, from click, contextMenu, shortcut, and actionBar', async () => {
    automation = false;
    for (const entry of ['click', 'contextMenu', 'shortcut', 'actionBar'] as Entry[]) {
      const outcome = await runInGame(ROWS[0], 'leftClick', entry, async () => {
        expect(question()).toEqual(['White', 'Blue']);
        act(() => {
          fireEvent.click(screen.getByRole('menuitem', { name: 'White' }));
        });
        await flush();
      });
      expect({ entry, wire: outcome.wire.map((c) => c[0]) }).toEqual({ entry, wire: ['incCounter', 'setCardAttr'] });
    }
  });
});

describe('several selected cards tapped from any entry point ask each question once, in order', () => {
  beforeAll(() => {
    testI18n.addResourceBundle('en-US', 'translation', manaText, true, true);
  });

  const menuText = () => screen.queryByRole('menu')?.textContent ?? null;

  // The desktop action bar acts on a single selected card only, so it has no several-card row.
  for (const entry of ['shortcut', 'contextMenu', 'mobileBar'] as Entry[]) {
    it(`a mana question, then a tap ability question (${entry})`, async () => {
      const restore = entry === 'mobileBar' ? stubCoarsePointer() : null;
      try {
        const { webClient, utils } = await mountGame('leftClick', true, ROWS[5], ROWS[6]);
        const game = webClient.request.game;
        select(cardEl(CARD_ID, 'battlefield'));
        act(() => {
          fireEvent.pointerDown(cardEl(CARD_ID + 1, 'battlefield'), { button: 0, clientX: 60, clientY: 60 });
        });
        act(() => {
          fireEvent.pointerUp(window, { button: 0, clientX: 60, clientY: 60, ctrlKey: true });
        });
        if (entry === 'shortcut') {
          act(() => {
            captured.registry!.run('game.tapCard');
          });
        } else if (entry === 'contextMenu') {
          openContextMenu(cardEl(CARD_ID, 'battlefield'));
          chooseMenuPath('Tap / Untap');
        } else {
          act(() => {
            fireEvent.click(barTapButton(entry));
          });
        }
        await flush();
        // Nothing is asked until the server asks which colour; the altar's tap is out, the other card waits behind it.
        const taps = vi.mocked(game.tapForMana).mock.calls;
        expect(taps).toHaveLength(1);
        act(() => {
          (taps[0][2] as (result: unknown) => void)({
            status: 'needsChoice', abilityIndex: 0, options: ['W', 'U'], amount: 1,
          });
        });
        await flush();
        expect(menuText()).toContain('Ashnod\'s Altar');
        fireEvent.click(screen.getByRole('menuitem', { name: 'Blue' }));
        await flush();
        expect(vi.mocked(game.tapForMana)).toHaveBeenCalledTimes(2);
        expect(menuText()).toContain('Prodigal Pyromancer');
        expect(menuText()).not.toContain('Ashnod');
        fireEvent.click(screen.getByRole('menuitem', { name: 'Just tap' }));
        await flush();
        expect(screen.queryByRole('menu')).not.toBeInTheDocument();
        expect(vi.mocked(game.activateAbility)).not.toHaveBeenCalled();
        utils.unmount();
      } finally {
        restore?.();
      }
    });
  }
});

describe('the menu\'s own Tap chip', () => {
  it('taps plainly and asks nothing more', async () => {
    const outcome = await runInGame(ROWS[6], 'leftClick', 'click', async () => {
      expect(question()).toEqual(TAP_ASK);
      act(() => {
        fireEvent.click(screen.getByRole('menuitem', { name: 'AbilityRadial.tap' }));
      });
      await flush();
    });
    expect(outcome.question).toBeNull();
    expect(outcome.wire.map((c) => c[0])).toEqual(['setCardAttr']);
  });
});

describe('the question asked for a tap', () => {
  it('sends nothing on Escape in off mode, and taps for the picked colour in rightDrag mode', async () => {
    const row = ROWS[0];
    for (const entry of ['contextMenu', 'shortcut', 'actionBar'] as Entry[]) {
      const escaped = await runInGame(row, 'off', entry, async () => {
        act(() => {
          fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
        });
        await flush();
      });
      expect(escaped).toEqual({ question: null, wire: [] });
    }
    for (const entry of ['contextMenu', 'shortcut', 'actionBar'] as Entry[]) {
      const picked = await runInGame(row, 'rightDrag', entry, async () => {
        act(() => {
          fireEvent.click(screen.getByRole('menuitem', { name: 'White' }));
        });
        await flush();
      });
      expect(picked.wire.map((c) => c[0])).toEqual(['tapForMana']);
    }
  });
});

describe('a land with an ability that costs mana (#872)', () => {
  const prairie = ROWS.find((row) => row.name === 'Rugged Prairie')!;

  it('sends the tap to the ability picked, and to the free one from the Tap option', async () => {
    const tapWith = (name: string) => runInGame(prairie, 'leftClick', 'click', async () => {
      act(() => {
        fireEvent.click(screen.getByRole('menuitem', { name }));
      });
      await flush();
    });
    expect((await tapWith('AbilityRadial.chip')).wire).toEqual([
      ['tapForMana', expect.objectContaining({ cardId: CARD_ID, abilityKey: 'A:1' })],
    ]);
    const [[command, params]] = (await tapWith('AbilityRadial.tapForMana')).wire;
    expect(command).toBe('tapForMana');
    expect(params).toMatchObject({ cardId: CARD_ID, abilityIndex: -1 });
    expect(params).not.toHaveProperty('abilityKey', 'A:1');
  });
});

describe('a question the server asks is answered by keys alone', () => {
  beforeAll(() => {
    testI18n.addResourceBundle('en-US', 'translation', manaText, true, true);
  });

  const press = (k: string) => act(() => {
    fireEvent.keyDown(document.body, { key: k });
  });
  const caption = () => screen.getAllByTestId('radial-menu-step-caption').at(-1)!;
  const names = () => sent(createdClient!.request.game).map((c) => c[0]);
  let createdClient: ReturnType<typeof createMockWebClient> | null = null;

  /** Taps the altar by the shortcut and has the server ask which colour. */
  async function askColour() {
    const { webClient, utils } = await mountGame('leftClick', true, ROWS[5]);
    createdClient = webClient;
    select(cardEl(CARD_ID, 'battlefield'));
    act(() => {
      captured.registry!.run('game.tapCard');
    });
    await flush();
    act(() => {
      (vi.mocked(webClient.request.game.tapForMana).mock.calls[0][2] as (result: unknown) => void)({
        status: 'needsChoice', abilityIndex: 0, options: ['W', 'U'], amount: 1,
      });
    });
    await flush();
    expect(caption()).toHaveTextContent('Ashnod\'s Altar');
    return { webClient, utils };
  }

  it('taps by the shortcut and answers the colour with its letter', async () => {
    const { webClient, utils } = await askColour();
    press('Escape');
    expect(screen.getByRole('menu')).toBeInTheDocument();
    press('u');
    await flush();
    const calls = vi.mocked(webClient.request.game.tapForMana).mock.calls;
    expect(calls).toHaveLength(2);
    expect(JSON.stringify(calls[1][1])).toMatch(/U/);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    utils.unmount();
  });

  it('taps by the shortcut and skips the colour with S, sending nothing more', async () => {
    const { webClient, utils } = await askColour();
    const before = names();
    press('s');
    await flush();
    expect(vi.mocked(webClient.request.game.tapForMana)).toHaveBeenCalledTimes(1);
    expect(names().slice(before.length)).toEqual(['setCardAttr']);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    utils.unmount();
  });

  it('answers a tap ability question by its number, then the next card\'s by S (just tap)', async () => {
    const { webClient, utils } = await mountGame('leftClick', true, ROWS[6], PINGER_TWO);
    createdClient = webClient;
    select(cardEl(CARD_ID, 'battlefield'));
    act(() => {
      fireEvent.pointerDown(cardEl(CARD_ID + 1, 'battlefield'), { button: 0, clientX: 60, clientY: 60 });
    });
    act(() => {
      fireEvent.pointerUp(window, { button: 0, clientX: 60, clientY: 60, ctrlKey: true });
    });
    act(() => {
      captured.registry!.run('game.tapCard');
    });
    await flush();
    expect(screen.getByRole('menu')).toHaveTextContent('Prodigal Pyromancer');

    const game = webClient.request.game;
    press('Escape');
    expect(screen.getByRole('menu')).toHaveTextContent('Prodigal Pyromancer');
    expect(screen.getByRole('menuitem', { name: 'Just tap' })).toHaveAttribute('aria-keyshortcuts', 'S');
    press('1');
    await flush();
    expect(vi.mocked(game.activateAbility)).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('menu')).toHaveTextContent('Prodigal Sorcerer');
    press('s');
    await flush();
    expect(vi.mocked(game.activateAbility)).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    utils.unmount();
  });
});

describe('several cards tapped together, and questions only the server can ask', () => {
  beforeAll(() => {
    testI18n.addResourceBundle('en-US', 'translation', manaText, true, true);
  });

  type OnResult = (result: unknown) => void;
  const resultOf = (game: { tapForMana: unknown }, call: number) =>
    (vi.mocked(game.tapForMana as (...args: unknown[]) => void).mock.calls[call][2]) as OnResult;
  const caption = () => screen.getAllByTestId('radial-menu-step-caption').at(-1)!;

  for (const mode of MODES) {
    it(`taps both cards at once, then asks the sacrifice of each on its own turn (${mode})`, async () => {
      const { webClient, utils } = await mountGame(mode, true, ROWS[5], ALTAR_TWO);
      select(cardEl(CARD_ID, 'battlefield'));
      act(() => {
        fireEvent.pointerDown(cardEl(CARD_ID + 1, 'battlefield'), { button: 0, clientX: 60, clientY: 60 });
      });
      act(() => {
        fireEvent.pointerUp(window, { button: 0, clientX: 60, clientY: 60, ctrlKey: true });
      });
      act(() => {
        captured.registry!.run('game.tapCard');
      });
      await flush();
      const game = webClient.request.game;
      expect(vi.mocked(game.tapForMana)).toHaveBeenCalledTimes(2);
      expect(screen.queryByRole('menu')).not.toBeInTheDocument();
      const ask = (call: number) => act(() => {
        resultOf(game, call)({ status: 'needsChoice', abilityIndex: 0, options: [], amount: 1, sacrificeCandidates: [99] });
      });
      ask(0);
      ask(1);
      await flush();
      expect(caption()).toHaveTextContent('Ashnod\'s Altar');
      expect(screen.getByRole('menuitem', { name: 'Skip all' })).toBeInTheDocument();
      fireEvent.click(screen.getByRole('menuitem', { name: 'Skip' }));
      await flush();
      expect(caption()).toHaveTextContent('Phyrexian Altar');
      expect(screen.queryByRole('menuitem', { name: 'Skip all' })).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole('menuitem', { name: 'Skip' }));
      await flush();
      expect(screen.queryByRole('menu')).not.toBeInTheDocument();
      utils.unmount();
    });
  }
});

describe('a colour picked with several lands selected', () => {
  type OnResult = (result: unknown) => void;

  it('asks each selected dual land its own colour instead of forcing the picked one on all', async () => {
    const { webClient, utils } = await mountGame('leftClick', true, ROWS[0], ROWS[0]);
    select(cardEl(CARD_ID, 'battlefield'));
    select(cardEl(CARD_ID + 1, 'battlefield'));
    plainClick(cardEl(CARD_ID, 'battlefield'));
    await flush();
    expect(question()).toEqual(['White', 'Blue']);
    expect(sent(webClient.request.game)).toEqual([]);
    act(() => {
      fireEvent.click(screen.getByRole('menuitem', { name: 'White' }));
    });
    await flush();
    const game = webClient.request.game;
    const taps = vi.mocked(game.tapForMana).mock.calls;
    expect(taps.map(([, params]) => params)).toEqual([
      expect.objectContaining({ cardId: CARD_ID, choice: [] }),
      expect.objectContaining({ cardId: CARD_ID + 1, choice: [] }),
    ]);
    const answer = (call: number, result: unknown) => act(() => {
      (taps[call][2] as OnResult)(result);
    });
    answer(0, { status: 'needsChoice', abilityIndex: 0, options: ['W', 'U'], amount: 1 });
    await flush();
    // The clicked land answers with the picked colour.
    expect(vi.mocked(game.tapForMana).mock.calls[2][1]).toEqual(expect.objectContaining({
      cardId: CARD_ID,
      abilityIndex: 0,
      choice: ['W'],
    }));
    // The other land asks its own colour in the pop-out instead of being sent W.
    answer(1, { status: 'needsChoice', abilityIndex: 0, options: ['W', 'U'], amount: 1 });
    await flush();
    expect(screen.getByRole('menuitem', { name: 'White' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Blue' })).toBeInTheDocument();
    expect(vi.mocked(game.tapForMana)).toHaveBeenCalledTimes(3);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Blue' }));
    await flush();
    expect(vi.mocked(game.tapForMana)).toHaveBeenCalledTimes(4);
    expect(vi.mocked(game.tapForMana).mock.calls[3][1]).toEqual(expect.objectContaining({
      cardId: CARD_ID + 1,
      abilityIndex: 0,
      choice: ['U'],
    }));
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    utils.unmount();
  });

  it('asks three selected dual lands and offers the clicked colour for all of them', async () => {
    const { webClient, utils } = await mountGame('leftClick', true, ROWS[0], ROWS[0], ROWS[0]);
    select(cardEl(CARD_ID, 'battlefield'));
    select(cardEl(CARD_ID + 1, 'battlefield'));
    select(cardEl(CARD_ID + 2, 'battlefield'));
    plainClick(cardEl(CARD_ID, 'battlefield'));
    await flush();
    expect(question()).toEqual(['White', 'Blue']);
    act(() => {
      fireEvent.click(screen.getByRole('menuitem', { name: 'White' }));
    });
    await flush();
    const game = webClient.request.game;
    const taps = vi.mocked(game.tapForMana).mock.calls;
    expect(taps.map(([, params]) => params.cardId)).toEqual([CARD_ID, CARD_ID + 1, CARD_ID + 2]);
    const answer = (call: number) => act(() => {
      (taps[call][2] as OnResult)({ status: 'needsChoice', abilityIndex: 0, options: ['W', 'U'], amount: 1 });
    });
    answer(0);
    answer(1);
    answer(2);
    await flush();
    const uses = () => vi.mocked(game.tapForMana).mock.calls.slice(3).map(([, params]) => [params.cardId, params.choice]);
    expect(uses()).toEqual([[CARD_ID, ['W']]]);
    expect(screen.getByRole('menuitem', { name: 'Use White for all' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Use White for all' }));
    await flush();
    expect(uses()).toEqual([
      [CARD_ID, ['W']],
      [CARD_ID + 1, ['W']],
      [CARD_ID + 2, ['W']],
    ]);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    utils.unmount();
  });

  it('leaves your land alone when the selected card is an opponent\'s attached one with the same id', async () => {
    opponentTable = [makeCard({
      id: CARD_ID + 1, name: ROWS[0].name, attachPlayerId: 1, attachZone: ZoneName.TABLE, attachCardId: CARD_ID,
    })];
    try {
      const { webClient, utils } = await mountGame('leftClick', true, ROWS[0], ROWS[0]);
      const theirs = document.querySelector(`[data-card][data-card-owner="2"][data-card-id="${CARD_ID + 1}"]`);
      expect(theirs).not.toBeNull();
      select(cardEl(CARD_ID, 'battlefield'));
      select(theirs!);
      plainClick(cardEl(CARD_ID, 'battlefield'));
      await flush();
      expect(question()).toEqual(['White', 'Blue']);
      act(() => {
        fireEvent.click(screen.getByRole('menuitem', { name: 'White' }));
      });
      await flush();
      expect(vi.mocked(webClient.request.game.tapForMana).mock.calls.map(([, params]) => params)).toEqual([
        expect.objectContaining({ cardId: CARD_ID }),
      ]);
      utils.unmount();
    } finally {
      opponentTable = [];
    }
  });
});

describe('a required question is open on another card in <Game />', () => {
  beforeAll(() => {
    testI18n.addResourceBundle('en-US', 'translation', manaText, true, true);
  });

  const CHOICE_ROW = ROWS[6];
  const BEARS_ROW = ROWS[8];
  const CHOICE_ID = CARD_ID + 1;
  const BEARS_ID = CARD_ID + 2;
  const caption = () => screen.getAllByTestId('radial-menu-step-caption').at(-1)!;
  const ENTRY_POINTS = ['click', 'contextMenu', 'shortcut', 'actionBar'] as const;

  for (const entry of ENTRY_POINTS) {
    it(`holds choice cards and still taps no-choice cards while open (${entry})`, async () => {
      const { webClient, utils } = await mountGame('leftClick', entry !== 'click', ROWS[5], CHOICE_ROW, BEARS_ROW);
      select(cardEl(CARD_ID, 'battlefield'));
      act(() => {
        captured.registry!.run('game.tapCard');
      });
      await flush();
      const game = webClient.request.game;
      act(() => {
        (vi.mocked(game.tapForMana).mock.calls[0][2] as (result: unknown) => void)({
          status: 'needsChoice', abilityIndex: 0, options: [], amount: 1, sacrificeCandidates: [99],
        });
      });
      await flush();
      expect(caption()).toHaveTextContent('Ashnod\'s Altar');

      const tapOther = (cardId: number) => {
        const el = cardEl(cardId, 'battlefield');
        if (entry === 'click') {
          plainClick(el);
        } else if (entry === 'contextMenu') {
          openContextMenu(el);
          chooseMenuPath('Tap / Untap');
        } else {
          select(el);
          if (entry === 'shortcut') {
            act(() => {
              captured.registry!.run('game.tapCard');
            });
          } else {
            act(() => {
              fireEvent.click(within(screen.getByRole('toolbar')).getByRole('button', { name: 'PermanentActionBar.tap' }));
            });
          }
        }
      };

      // Deselect Ashnod's Altar first for selection-based entries.
      if (entry === 'shortcut' || entry === 'actionBar') {
        select(cardEl(CARD_ID, 'battlefield'));
      }

      const beforeChoice = sent(game).length;
      tapOther(CHOICE_ID);
      await flush();
      expect(sent(game).slice(beforeChoice).map((c) => c[0])).toEqual([]);
      expect(caption()).toHaveTextContent('Ashnod\'s Altar');

      if (entry === 'shortcut' || entry === 'actionBar') {
        select(cardEl(CHOICE_ID, 'battlefield'));
      }

      const beforeBears = sent(game).length;
      tapOther(BEARS_ID);
      await flush();
      expect(sent(game).slice(beforeBears).map((c) => c[0])).toEqual(['setCardAttr']);
      expect(caption()).toHaveTextContent('Ashnod\'s Altar');

      utils.unmount();
    });
  }
});

describe('a land with one mana ability and another ability', () => {
  const utilityLand = ROWS.find((row) => row.name === 'Utility Land')!;

  beforeAll(() => {
    testI18n.addResourceBundle('en-US', 'translation', abilityText, true, true);
  });

  it('names the mana on its Tap option, and taps for it once by a click or by keys', async () => {
    const tapOption = () => screen.getByRole('menuitem', { name: 'Tap: Colorless' });
    const picks = {
      pointer: () => {
        act(() => {
          fireEvent.click(tapOption());
        });
      },
      keys: () => {
        act(() => {
          fireEvent.keyDown(screen.getByRole('menu'), { key: 'ArrowRight' });
        });
        expect(tapOption()).toHaveAttribute('data-highlighted', 'true');
        act(() => {
          fireEvent.keyDown(screen.getByRole('menu'), { key: 'Enter' });
        });
      },
    };
    for (const entry of ['click', 'shortcut', 'mobileBar'] as Entry[]) {
      for (const pick of Object.values(picks)) {
        const outcome = await runInGame(utilityLand, 'leftClick', entry, async () => {
          pick();
          await flush();
        });
        expect(outcome.question).toBeNull();
        expect(outcome.wire.map((c) => c[0])).toEqual(['tapForMana']);
      }
    }
  });
});
