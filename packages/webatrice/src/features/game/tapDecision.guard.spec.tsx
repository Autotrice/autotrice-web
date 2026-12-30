// Guard for "same action, same result": tapping an untapped card from every entry point asks the same question on the
// same card and sends the same commands, in every radial activation mode. A row that differs between entry points or
// modes fails here. The one deliberate difference: in left-click mode a plain click on a card
// whose abilities do not tap it opens their pop-out (see ability-clicks.layout.spec.ts).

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
  abilities?: Array<{ cost: string; text: string }>;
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
  { name: 'Mystic Server', asks: null, sends: ['tapForMana'], typeLine: 'Artifact',
    text: '{T}: Add one mana of any type that a land you control could produce.' },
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

const MODES = ['leftClick', 'rightDrag', 'middleDrag', 'off'] as const;
type Mode = (typeof MODES)[number];

type Entry = 'click' | 'shortcut' | 'contextMenu' | 'actionBar' | 'mobileBar' | 'doubleClick';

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

async function settle() {
  for (let i = 0; i < 4; i++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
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

async function mount(mode: Mode, doubleClickToPlay: boolean, ...rows: Row[]) {
  return mountWithTapped(mode, doubleClickToPlay, false, ...rows);
}

async function mountWithTapped(mode: Mode, doubleClickToPlay: boolean, tapped: boolean, ...rows: Row[]) {
  setPrefs(mode, doubleClickToPlay);
  const webClient = createMockWebClient();
  const lookup = (async (inputs: Array<string | { name: string }>) =>
    new Map(inputs.map((i) => {
      const name = typeof i === 'string' ? i : i.name;
      const r = [...ROWS, ALTAR_TWO, PINGER_TWO, PETAL].find((x) => x.name === name);
      return [name, r
        ? { found: true, source: 'scryfall', name, typeLine: r.typeLine, text: r.text, printings: [] }
        : { found: false, source: 'unknown', name, printings: [] }];
    })));
  vi.mocked(lookupCards).mockImplementation(lookup as never);
  vi.mocked(lookupCard).mockImplementation((async (name: string) => (await lookup([name])).get(name)) as never);
  vi.mocked(lookupCardsCached).mockImplementation(lookup as never);
  vi.mocked(webClient.request.game.queryCardSupport).mockImplementation((async (_id: number, args: { cardName: string }) => {
    const found = [...ROWS, ALTAR_TWO, PINGER_TWO, PETAL].find((x) => x.name === args.cardName);
    return {
      status: 'automated',
      reasons: [],
      summary: '',
      faceNames: [],
      altCosts: [],
      abilities: (found?.abilities ?? []).map((a, index) => ({
        index, text: a.text, cost: a.cost, isManaAbility: false, isCycling: false,
        zone: 'table', abilityKey: '', automated: true, reason: '',
      })),
    };
  }) as never);
  const preloadedState = buildSeatGameState(spec(...rows));
  preloadedState.games!.games![1]!.info.rulesCapabilities = 1n << 10n;
  if (tapped) {
    const card = preloadedState.games!.games![1]!.players![1]!.zones!.table!.byId![CARD_ID];
    if (card) {
      card.tapped = true;
    }
  }
  const utils = renderWithProviders(<Game />, { preloadedState, webClient });
  await settle();
  return { webClient, utils };
}

async function run(row: Row, mode: Mode, entry: Entry, after?: () => Promise<void> | void) {
  const restoreMedia = entry === 'mobileBar' ? stubCoarsePointer() : null;
  try {
    return await runEntry(row, mode, entry, after);
  } finally {
    restoreMedia?.();
  }
}

async function runEntry(row: Row, mode: Mode, entry: Entry, after?: () => Promise<void> | void) {
  const { webClient, utils } = await mount(mode, entry !== 'click', row);
  tapBy(entry);
  await settle();
  await after?.();
  const outcome = { question: question(), wire: sent(webClient.request.game) };
  utils.unmount();
  return outcome;
}

function tapBy(entry: Entry) {
  const el = cardEl(CARD_ID, 'battlefield');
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

afterEach(() => {
  automation = true;
  captured.registry = null;
  vi.mocked(usePreference).mockImplementation(
    ((key: keyof typeof PREFERENCE_DEFAULTS) => PREFERENCE_DEFAULTS[key]) as typeof usePreference,
  );
});

const ENTRIES: Entry[] = ['click', 'doubleClick', 'contextMenu', 'shortcut', 'actionBar', 'mobileBar'];

describe('tapping an untapped card gives one result from every entry point and every activation mode', () => {
  for (const row of ROWS) {
    it(`${row.name}`, async () => {
      for (const mode of MODES) {
        for (const entry of ENTRIES) {
          const outcome = await run(row, mode, entry);
          expect({ row: row.name, mode, entry, question: outcome.question, wire: outcome.wire.map((c) => c[0]) }).toEqual({
            row: row.name, mode, entry, question: row.asks, wire: row.sends,
          });
        }
      }
    }, 600000);
  }
});

describe('a card whose only ability does not tap it', () => {
  it('taps once and asks nothing, before and after the server lists the ability, from every entry point but a click', async () => {
    for (const mode of MODES) {
      for (const entry of ENTRIES.filter((e) => e !== 'click')) {
        const restore = entry === 'mobileBar' ? stubCoarsePointer() : null;
        const { webClient, utils } = await mount(mode, true, PETAL);
        const answers: Array<(support: unknown) => void> = [];
        vi.mocked(webClient.request.game.queryCardSupport).mockImplementation((() =>
          new Promise((resolve) => answers.push(resolve))) as never);
        tapBy(entry);
        await settle();
        const outcome = () => ({ mode, entry, question: question(), wire: sent(webClient.request.game).map((c) => c[0]) });
        const expected = { mode, entry, question: null, wire: ['setCardAttr'] };
        expect(outcome()).toEqual(expected);
        expect(answers.length).toBeGreaterThan(0);
        act(() => answers.forEach((answer) => answer({
          status: 'automated', reasons: [], summary: '', faceNames: [], altCosts: [],
          abilities: [{
            index: 0, text: 'Draw a card.', cost: '2', isManaAbility: false, isCycling: false,
            zone: 'table', abilityKey: '', automated: true, reason: '',
          }],
        })));
        await settle();
        expect(outcome()).toEqual(expected);
        utils.unmount();
        restore?.();
      }
    }
  }, 600000);
});

describe('a tap by shortcut while the click\'s own pop-out is open on the card', () => {
  for (const doubleClickToPlay of [true, false]) {
    it(`closes the pop-out and taps once, whatever the server answers (double-click to play ${doubleClickToPlay})`, async () => {
      const { webClient, utils } = await mount('leftClick', doubleClickToPlay, PETAL);
      const answers: Array<(support: unknown) => void> = [];
      vi.mocked(webClient.request.game.queryCardSupport).mockImplementation((() =>
        new Promise((resolve) => answers.push(resolve))) as never);
      plainClick(cardEl(CARD_ID, 'battlefield'));
      await settle();
      expect(question()).not.toBeNull();
      act(() => {
        captured.registry!.run('game.tapCard');
      });
      await settle();
      expect(question()).toBeNull();
      act(() => answers.forEach((answer) => answer({
        status: 'automated', reasons: [], summary: '', faceNames: [], altCosts: [], abilities: [],
      })));
      await settle();
      expect(question()).toBeNull();
      expect(sent(webClient.request.game).map((c) => c[0])).toEqual(['setCardAttr']);
      utils.unmount();
    }, 120000);
  }
});

describe('untapping by shortcut while the click\'s own pop-out is open on a tapped card', () => {
  for (const doubleClickToPlay of [true, false]) {
    it(`closes the pop-out and untaps once, whatever the server answers (double-click to play ${doubleClickToPlay})`, async () => {
      const { webClient, utils } = await mountWithTapped('leftClick', doubleClickToPlay, true, PETAL);

      const answers: Array<(support: unknown) => void> = [];
      vi.mocked(webClient.request.game.queryCardSupport).mockImplementation((() =>
        new Promise((resolve) => answers.push(resolve))) as never);

      plainClick(cardEl(CARD_ID, 'battlefield'));
      await settle();
      expect(question()).not.toBeNull();

      act(() => {
        captured.registry!.run('game.tapCard');
      });
      await settle();
      expect(question()).toBeNull();

      act(() => answers.forEach((answer) => answer({
        status: 'automated', reasons: [], summary: '', faceNames: [], altCosts: [], abilities: [],
      })));
      await settle();
      expect(question()).toBeNull();

      // The shortcut should have sent setCardAttr exactly once (to untap), and NOT re-tapped.
      const calls = sent(webClient.request.game).filter((c) => c[0] === 'setCardAttr');
      expect(calls.length).toBe(1);

      utils.unmount();
    }, 120000);
  }
});

describe('with card automation off, every entry point asks before it taps, as a click does', () => {
  // Manual play: no server tap and no ability questions, but a land with several colours still asks on the card first.
  const OFF_ROWS: Array<{ row: Row; asks: string[] | null; wire: string[] }> = [
    { row: ROWS[0], asks: ['White', 'Blue'], wire: [] },
    { row: ROWS[1], asks: null, wire: ['incCounter', 'setCardAttr'] },
    { row: ROWS[8], asks: null, wire: ['setCardAttr'] },
  ];

  for (const { row, asks, wire } of OFF_ROWS) {
    it(`${row.name}`, async () => {
      automation = false;
      for (const mode of ['leftClick', 'rightDrag'] as const) {
        for (const entry of ENTRIES) {
          const outcome = await run(row, mode, entry);
          expect({ mode, entry, question: outcome.question, wire: outcome.wire.map((c) => c[0]) })
            .toEqual({ mode, entry, question: asks, wire });
        }
      }
    }, 600000);
  }

  it('taps for the picked colour only after the pick, from every entry point', async () => {
    automation = false;
    for (const entry of ['click', 'contextMenu', 'shortcut', 'actionBar'] as Entry[]) {
      const outcome = await run(ROWS[0], 'leftClick', entry, async () => {
        expect(question()).toEqual(['White', 'Blue']);
        act(() => {
          fireEvent.click(screen.getByRole('menuitem', { name: 'White' }));
        });
        await settle();
      });
      expect({ entry, wire: outcome.wire.map((c) => c[0]) }).toEqual({ entry, wire: ['incCounter', 'setCardAttr'] });
    }
  }, 300000);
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
        const { webClient, utils } = await mount('leftClick', true, ROWS[5], ROWS[6]);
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
        await settle();
        // Nothing is asked until the server asks which colour; the altar's tap is out, the other card waits behind it.
        const taps = vi.mocked(game.tapForMana).mock.calls;
        expect(taps).toHaveLength(1);
        act(() => {
          (taps[0][2] as (result: unknown) => void)({
            status: 'needsChoice', abilityIndex: 0, options: ['W', 'U'], amount: 1,
          });
        });
        await settle();
        expect(menuText()).toContain('Ashnod\'s Altar');
        fireEvent.click(screen.getByRole('menuitem', { name: 'Blue' }));
        await settle();
        expect(vi.mocked(game.tapForMana)).toHaveBeenCalledTimes(2);
        expect(menuText()).toContain('Prodigal Pyromancer');
        expect(menuText()).not.toContain('Ashnod');
        fireEvent.click(screen.getByRole('menuitem', { name: 'Just tap' }));
        await settle();
        expect(screen.queryByRole('menu')).not.toBeInTheDocument();
        expect(vi.mocked(game.activateAbility)).not.toHaveBeenCalled();
        utils.unmount();
      } finally {
        restore?.();
      }
    }, 120000);
  }
});

describe('a permanent with nothing to choose', () => {
  it('shows no menu at all when tapped, not even a loading one, from every entry point', async () => {
    for (const row of [ROWS[8], ROWS[1], ROWS[3]]) {
      for (const mode of ['leftClick', 'rightDrag'] as const) {
        for (const entry of ['click', 'shortcut', 'contextMenu', 'actionBar', 'mobileBar'] as Entry[]) {
          const restore = entry === 'mobileBar' ? stubCoarsePointer() : null;
          const { webClient, utils } = await mount(mode, entry !== 'click', row);
          const el = cardEl(CARD_ID, 'battlefield');
          const seen: Array<string | null> = [];
          const observer = new MutationObserver(() => {
            seen.push(screen.queryByRole('menu')?.textContent ?? null);
          });
          observer.observe(document.body, { childList: true, subtree: true });
          if (entry === 'click') {
            plainClick(el);
          } else if (entry === 'contextMenu') {
            openContextMenu(el);
            chooseMenuPath('Tap / Untap');
          } else {
            select(el);
            act(() => {
              if (entry === 'shortcut') {
                captured.registry!.run('game.tapCard');
              } else {
                fireEvent.click(barTapButton(entry));
              }
            });
          }
          expect({ row: row.name, mode, entry, menu: screen.queryByRole('menu') }).toEqual({
            row: row.name, mode, entry, menu: null,
          });
          await settle();
          observer.disconnect();
          expect({ row: row.name, mode, entry, menus: seen.filter((text) => text !== null && !/Tap \/ Untap/.test(text)) })
            .toEqual({ row: row.name, mode, entry, menus: [] });
          expect({ row: row.name, mode, entry, sentCount: sent(webClient.request.game).length > 0 }).toEqual({
            row: row.name, mode, entry, sentCount: true,
          });
          utils.unmount();
          restore?.();
        }
      }
    }
  }, 600000);
});

describe('the menu\'s own Tap chip', () => {
  it('taps plainly and asks nothing more', async () => {
    const outcome = await run(ROWS[6], 'leftClick', 'click', async () => {
      expect(question()).toEqual(TAP_ASK);
      act(() => {
        fireEvent.click(screen.getByRole('menuitem', { name: 'AbilityRadial.tap' }));
      });
      await settle();
    });
    expect(outcome.question).toBeNull();
    expect(outcome.wire.map((c) => c[0])).toEqual(['setCardAttr']);
  }, 120000);
});

describe('the question asked for a tap', () => {
  it('sends nothing on Escape, and the card stays untapped', async () => {
    const row = ROWS[0];
    for (const entry of ['contextMenu', 'shortcut', 'actionBar'] as Entry[]) {
      const outcome = await run(row, 'off', entry, async () => {
        act(() => {
          fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
        });
        await settle();
      });
      expect(outcome).toEqual({ question: null, wire: [] });
    }
  }, 120000);

  it('taps for the picked colour only after the pick', async () => {
    const row = ROWS[0];
    for (const entry of ['contextMenu', 'shortcut', 'actionBar'] as Entry[]) {
      const outcome = await run(row, 'rightDrag', entry, async () => {
        act(() => {
          fireEvent.click(screen.getByRole('menuitem', { name: 'White' }));
        });
        await settle();
      });
      expect(outcome.wire.map((c) => c[0])).toEqual(['tapForMana']);
    }
  }, 120000);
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
    const { webClient, utils } = await mount('leftClick', true, ROWS[5]);
    createdClient = webClient;
    select(cardEl(CARD_ID, 'battlefield'));
    act(() => {
      captured.registry!.run('game.tapCard');
    });
    await settle();
    act(() => {
      (vi.mocked(webClient.request.game.tapForMana).mock.calls[0][2] as (result: unknown) => void)({
        status: 'needsChoice', abilityIndex: 0, options: ['W', 'U'], amount: 1,
      });
    });
    await settle();
    expect(caption()).toHaveTextContent('Ashnod\'s Altar');
    return { webClient, utils };
  }

  it('taps by the shortcut and answers the colour with its letter', async () => {
    const { webClient, utils } = await askColour();
    press('Escape');
    expect(screen.getByRole('menu')).toBeInTheDocument();
    press('u');
    await settle();
    const calls = vi.mocked(webClient.request.game.tapForMana).mock.calls;
    expect(calls).toHaveLength(2);
    expect(JSON.stringify(calls[1][1])).toMatch(/U/);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    utils.unmount();
  }, 120000);

  it('taps by the shortcut and skips the colour with S, sending nothing more', async () => {
    const { webClient, utils } = await askColour();
    const before = names();
    press('s');
    await settle();
    expect(vi.mocked(webClient.request.game.tapForMana)).toHaveBeenCalledTimes(1);
    expect(names().slice(before.length)).toEqual(['setCardAttr']);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    utils.unmount();
  }, 120000);

  async function askAbilities() {
    const { webClient, utils } = await mount('leftClick', true, ROWS[6], PINGER_TWO);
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
    await settle();
    expect(screen.getByRole('menu')).toHaveTextContent('Prodigal Pyromancer');
    return { webClient, utils };
  }

  it('answers a tap ability question by its number, then the next card\'s by S (just tap)', async () => {
    const { webClient, utils } = await askAbilities();
    const game = webClient.request.game;
    press('Escape');
    expect(screen.getByRole('menu')).toHaveTextContent('Prodigal Pyromancer');
    expect(screen.getByRole('menuitem', { name: 'Just tap' })).toHaveAttribute('aria-keyshortcuts', 'S');
    press('1');
    await settle();
    expect(vi.mocked(game.activateAbility)).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('menu')).toHaveTextContent('Prodigal Sorcerer');
    press('s');
    await settle();
    expect(vi.mocked(game.activateAbility)).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    utils.unmount();
  }, 120000);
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
      const { webClient, utils } = await mount(mode, true, ROWS[5], ALTAR_TWO);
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
      await settle();
      const game = webClient.request.game;
      expect(vi.mocked(game.tapForMana)).toHaveBeenCalledTimes(2);
      expect(screen.queryByRole('menu')).not.toBeInTheDocument();
      const ask = (call: number) => act(() => {
        resultOf(game, call)({ status: 'needsChoice', abilityIndex: 0, options: [], amount: 1, sacrificeCandidates: [99] });
      });
      ask(0);
      ask(1);
      await settle();
      expect(caption()).toHaveTextContent('Ashnod\'s Altar');
      expect(screen.getByRole('menuitem', { name: 'Skip all' })).toBeInTheDocument();
      fireEvent.click(screen.getByRole('menuitem', { name: 'Skip' }));
      await settle();
      expect(caption()).toHaveTextContent('Phyrexian Altar');
      expect(screen.queryByRole('menuitem', { name: 'Skip all' })).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole('menuitem', { name: 'Skip' }));
      await settle();
      expect(screen.queryByRole('menu')).not.toBeInTheDocument();
      utils.unmount();
    }, 120000);
  }
});

describe('a colour picked with several lands selected', () => {
  type OnResult = (result: unknown) => void;

  it('asks each selected dual land its own colour instead of forcing the picked one on all', async () => {
    const { webClient, utils } = await mount('leftClick', true, ROWS[0], ROWS[0]);
    select(cardEl(CARD_ID, 'battlefield'));
    select(cardEl(CARD_ID + 1, 'battlefield'));
    plainClick(cardEl(CARD_ID, 'battlefield'));
    await settle();
    expect(question()).toEqual(['White', 'Blue']);
    expect(sent(webClient.request.game)).toEqual([]);
    act(() => {
      fireEvent.click(screen.getByRole('menuitem', { name: 'White' }));
    });
    await settle();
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
    await settle();
    // The clicked land answers with the picked colour.
    expect(vi.mocked(game.tapForMana).mock.calls[2][1]).toEqual(expect.objectContaining({
      cardId: CARD_ID,
      abilityIndex: 0,
      choice: ['W'],
    }));
    // The other land asks its own colour in the pop-out instead of being sent W.
    answer(1, { status: 'needsChoice', abilityIndex: 0, options: ['W', 'U'], amount: 1 });
    await settle();
    expect(screen.getByRole('menuitem', { name: 'White' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Blue' })).toBeInTheDocument();
    expect(vi.mocked(game.tapForMana)).toHaveBeenCalledTimes(3);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Blue' }));
    await settle();
    expect(vi.mocked(game.tapForMana)).toHaveBeenCalledTimes(4);
    expect(vi.mocked(game.tapForMana).mock.calls[3][1]).toEqual(expect.objectContaining({
      cardId: CARD_ID + 1,
      abilityIndex: 0,
      choice: ['U'],
    }));
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    utils.unmount();
  }, 120000);

  it('asks three selected dual lands and offers the clicked colour for all of them', async () => {
    const { webClient, utils } = await mount('leftClick', true, ROWS[0], ROWS[0], ROWS[0]);
    select(cardEl(CARD_ID, 'battlefield'));
    select(cardEl(CARD_ID + 1, 'battlefield'));
    select(cardEl(CARD_ID + 2, 'battlefield'));
    plainClick(cardEl(CARD_ID, 'battlefield'));
    await settle();
    expect(question()).toEqual(['White', 'Blue']);
    act(() => {
      fireEvent.click(screen.getByRole('menuitem', { name: 'White' }));
    });
    await settle();
    const game = webClient.request.game;
    const taps = vi.mocked(game.tapForMana).mock.calls;
    expect(taps.map(([, params]) => params.cardId)).toEqual([CARD_ID, CARD_ID + 1, CARD_ID + 2]);
    const answer = (call: number) => act(() => {
      (taps[call][2] as OnResult)({ status: 'needsChoice', abilityIndex: 0, options: ['W', 'U'], amount: 1 });
    });
    answer(0);
    answer(1);
    answer(2);
    await settle();
    const uses = () => vi.mocked(game.tapForMana).mock.calls.slice(3).map(([, params]) => [params.cardId, params.choice]);
    expect(uses()).toEqual([[CARD_ID, ['W']]]);
    expect(screen.getByRole('menuitem', { name: 'Use White for all' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Use White for all' }));
    await settle();
    expect(uses()).toEqual([
      [CARD_ID, ['W']],
      [CARD_ID + 1, ['W']],
      [CARD_ID + 2, ['W']],
    ]);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    utils.unmount();
  }, 120000);

  it('leaves your land alone when the selected card is an opponent\'s attached one with the same id', async () => {
    opponentTable = [makeCard({
      id: CARD_ID + 1, name: ROWS[0].name, attachPlayerId: 1, attachZone: ZoneName.TABLE, attachCardId: CARD_ID,
    })];
    try {
      const { webClient, utils } = await mount('leftClick', true, ROWS[0], ROWS[0]);
      const theirs = document.querySelector(`[data-card][data-card-owner="2"][data-card-id="${CARD_ID + 1}"]`);
      expect(theirs).not.toBeNull();
      select(cardEl(CARD_ID, 'battlefield'));
      select(theirs!);
      plainClick(cardEl(CARD_ID, 'battlefield'));
      await settle();
      expect(question()).toEqual(['White', 'Blue']);
      act(() => {
        fireEvent.click(screen.getByRole('menuitem', { name: 'White' }));
      });
      await settle();
      expect(vi.mocked(webClient.request.game.tapForMana).mock.calls.map(([, params]) => params)).toEqual([
        expect.objectContaining({ cardId: CARD_ID }),
      ]);
      utils.unmount();
    } finally {
      opponentTable = [];
    }
  }, 120000);
});

describe('a required question is open on another card', () => {
  beforeAll(() => {
    testI18n.addResourceBundle('en-US', 'translation', manaText, true, true);
  });

  // Not a land: a land's colours are not offered while a mana question is pending (`manaChoicePending`), so a click on it taps too.
  const CHOICE_ROW = ROWS[6];
  const BEARS_ROW = ROWS[8];
  const CHOICE_ID = CARD_ID + 1;
  const BEARS_ID = CARD_ID + 2;
  const caption = () => screen.getAllByTestId('radial-menu-step-caption').at(-1)!;

  /** Taps the altar, whose sacrifice question the server raises: a required pop-out is then open on it. */
  async function openRequired(mode: Mode, entry: string) {
    const { webClient, utils } = await mount(mode, entry !== 'click', ROWS[5], CHOICE_ROW, BEARS_ROW);
    select(cardEl(CARD_ID, 'battlefield'));
    act(() => {
      captured.registry!.run('game.tapCard');
    });
    await settle();
    const game = webClient.request.game;
    act(() => {
      (vi.mocked(game.tapForMana).mock.calls[0][2] as (result: unknown) => void)({
        status: 'needsChoice', abilityIndex: 0, options: [], amount: 1, sacrificeCandidates: [99],
      });
    });
    await settle();
    expect(caption()).toHaveTextContent('Ashnod\'s Altar');
    return { game, utils };
  }

  const ENTRY_POINTS = ['click', 'contextMenu', 'shortcut', 'actionBar'] as const;

  function tapCard(entry: (typeof ENTRY_POINTS)[number], cardId: number) {
    const el = cardEl(cardId, 'battlefield');
    if (entry === 'click') {
      plainClick(el);
    } else if (entry === 'contextMenu') {
      openContextMenu(el);
      chooseMenuPath('Tap / Untap');
    } else {
      // The altar stays selected after its tap (the mock server never untaps it): deselect it, then select the card.
      select(cardEl(CARD_ID, 'battlefield'));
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
  }

  for (const mode of MODES) {
    it(`a card with a choice sends nothing and the open question stays, from every entry point (${mode})`, async () => {
      for (const entry of ENTRY_POINTS) {
        const { game, utils } = await openRequired(mode, entry);
        const before = sent(game).length;
        tapCard(entry, CHOICE_ID);
        await settle();
        expect({ entry, extra: sent(game).slice(before).map((c) => c[0]) }).toEqual({ entry, extra: [] });
        expect(caption()).toHaveTextContent('Ashnod\'s Altar');
        utils.unmount();
      }
    }, 600000);

    it(`a card with nothing to choose still taps while the question is open (${mode})`, async () => {
      for (const entry of ENTRY_POINTS) {
        const { game, utils } = await openRequired(mode, entry);
        const before = sent(game).length;
        tapCard(entry, BEARS_ID);
        await settle();
        expect({ entry, extra: sent(game).slice(before).map((c) => c[0]) }).toEqual({ entry, extra: ['setCardAttr'] });
        expect(caption()).toHaveTextContent('Ashnod\'s Altar');
        utils.unmount();
      }
    }, 600000);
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
        const outcome = await run(utilityLand, 'leftClick', entry, async () => {
          pick();
          await settle();
        });
        expect(outcome.question).toBeNull();
        expect(outcome.wire.map((c) => c[0])).toEqual(['tapForMana']);
      }
    }
  }, 120000);
});
