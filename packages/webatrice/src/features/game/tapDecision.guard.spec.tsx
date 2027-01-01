// Guard for "same action, same result": tapping an untapped card from every entry point asks the same question on the
// same card and sends the same commands, in every radial activation mode. A row that differs between entry points or
// modes fails here. The one deliberate difference: in left-click mode a plain click on a card
// whose abilities do not tap it opens their pop-out (see ability-clicks.layout.spec.ts).
//
// These are the slim <Game /> integration tests: all 6 UI entry points (click, doubleClick, contextMenu, shortcut,
// actionBar, mobileBar) funnel through the shared tap decision path, plus end-to-end keyboard/selection flows.
// The row x mode x path matrix is in tapDecision.unit.spec.tsx.

import { act, fireEvent, screen, within } from '@testing-library/react';
import { makeCard } from '@autotrice/data/testing';
import { ZoneName } from '@autotrice/sockatrice';

import { PREFERENCE_DEFAULTS } from '@app/types';
import { usePreference } from '../../hooks/useSettings';
import { createMockWebClient, renderWithProviders } from '../../__test-utils__';
import { cardEl, chooseMenuPath, openContextMenu } from './__test-utils__/seatFixtures';
import { type SeatShortcutRegistry } from './components/ui/SeatShortcutsContext';
import abilityText from './components/ui/RadialMenu/abilities/AbilityRadial.i18n.json';
import manaText from './components/ui/RadialMenu/lands/ManaChoice.i18n.json';
import { testI18n } from '../../__test-utils__/renderWithProviders';
import Game from './Game';
import {
  Row,
  TAP_ASK,
  ROWS,
  ALTAR_TWO,
  PETAL,
  PINGER_TWO,
  MODES,
  Mode,
  Entry,
  ENTRIES,
  CARD_ID,
  gameSettings,
  setPrefs,
  flush,
  sent,
  question,
  configureMocks,
  preloadedStateFor,
} from './__test-utils__/tapDecisionFixtures';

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
  gameSettings.automation = true;
  captured.registry = null;
  vi.mocked(usePreference).mockImplementation(
    ((key: keyof typeof PREFERENCE_DEFAULTS) => PREFERENCE_DEFAULTS[key]) as typeof usePreference,
  );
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
    gameSettings.automation = false;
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
    gameSettings.opponentTable = [makeCard({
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
      gameSettings.opponentTable = [];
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
