import { resolve } from 'node:path';

import type { BrowserContext, BrowserContextOptions, Locator, Page } from '@playwright/test';

import { expect, test } from '../fixtures/test';
import { joinFirstRoom, registerAndReachRooms } from '../fixtures/flows';
import { t } from '../fixtures/i18n';
import {
  centerOf,
  clickCard,
  expectPool,
  expectTapped,
  poolCount,
  popOut,
  popOutDim,
  popOutOption,
  type RadialMode,
  setRadialMode,
  type Point,
  type PoolColor,
  visiblePointOf,
} from '../fixtures/radial';
import { randomSuffix } from '../fixtures/users';
import { GamePage } from '../pages';

// The card pop-out (#686, #704) on a dual land in a real browser against Servatrice: what the jsdom suites
// (radialActivationModes.spec.tsx and friends) cannot show (#690). Arrows drawn from a land, the big preview on a
// middle-button hold, a press on the dimmed board that must only close the pop-out, a real touch long-press, and each
// colour picked with each mode's own gesture, checked by the mana the server adds.
// The land is Taiga ({T}: Add {R} or {G}.), from the e2e Scryfall fixtures, so it opens a pop-out with two options.
//
// Every "nothing happened" check is followed by a tap the server must apply, then checked again: the server applies a
// seat's commands in order, so a stray tap or play sent by the press under test would have landed by then.

const TAIGA_DECK = resolve(__dirname, '..', 'fixtures', 'decks', 'taiga-60.cod');

interface SoloTaigaGame {
  page: Page;
  game: GamePage;
  me: string;
}

/**
 * A one-player game with two untapped Taigas on the battlefield and `inHand` more in hand. A `mode` other than the
 * left-click default is picked in Settings first, as a player would.
 */
async function soloTaigaGame(
  newContext: (options?: BrowserContextOptions) => Promise<BrowserContext>,
  { inHand = 0, mode = 'leftClick', ...options }: BrowserContextOptions & { inHand?: number; mode?: RadialMode } = {},
): Promise<SoloTaigaGame> {
  // Reduced motion: no pop-out animation, so an option's position read once it shows is where it stays.
  const page = await (await newContext({ reducedMotion: 'reduce', ...options })).newPage();
  const session = await registerAndReachRooms(page);
  if (mode !== 'leftClick') {
    await setRadialMode(page, mode);
    await session.rooms.waitForRoomList();
  }
  await joinFirstRoom(page, session.rooms);
  await session.rooms.createGame(`popout-${randomSuffix()}`, { maxPlayers: 1 });
  const game = new GamePage(page);
  await game.loadDeck(TAIGA_DECK);
  await game.setReady();
  await game.waitForBoard();
  for (let i = 1; i <= 2; i++) {
    await game.drawCard();
    await game.playCardFromHand('Taiga');
    await expect(game.cardsOnBoard()).toHaveCount(i, { timeout: 15_000 });
  }
  for (let i = 1; i <= inHand; i++) {
    await game.drawCard();
    await expect(handCards(game)).toHaveCount(i, { timeout: 15_000 });
  }
  await page.mouse.move(0, 0);
  return { page, game, me: session.user.username };
}

function handCards(game: GamePage): Locator {
  return game.localTray.locator('[data-card][data-zone="hand"]');
}

async function readPool(page: Page): Promise<Record<PoolColor, number>> {
  return { Red: await poolCount(page, 'Red'), Green: await poolCount(page, 'Green') };
}

/** Left-click mode (the default): a click on the land opens its pop-out, a click on an option taps for it. */
async function tapForColor(page: Page, land: Locator, color: PoolColor): Promise<void> {
  await clickCard(page, land);
  await expect(popOut(page)).toBeVisible();
  await popOutOption(page, color).click();
  await expect(popOut(page)).toBeHidden();
  await expectTapped(land, true);
}

/** Moves the pointer onto an option of the open pop-out and waits for it to light up. */
async function highlightOption(page: Page, color: PoolColor): Promise<void> {
  const option = popOutOption(page, color);
  const target = await centerOf(option);
  await page.mouse.move(target.x, target.y, { steps: 6 });
  await expect(option).toHaveAttribute('data-highlighted', 'true');
}

test('right-drag mode: "Draw arrow..." from a land\'s right-click menu draws an arrow', async ({ newContext, browserName }) => {
  test.setTimeout(240_000);
  // Firefox and WebKit: in CI the pick that "Draw arrow..." starts here was sometimes gone before the click on the target
  // (the click then selected the card), and a later left-click did not open the pop-out. Not understood yet; noted in
  // the #690 PR. Chromium only until it is.
  test.skip(browserName !== 'chromium', 'Draw-arrow pick after a right-drag-mode right-click is unreliable here');
  const { page, game, me } = await soloTaigaGame(newContext, { mode: 'rightDrag' });
  const [first, second] = [game.cardsOnBoard().nth(0), game.cardsOnBoard().nth(1)];

  await test.step('the right-click opens the card menu, not the pop-out', async () => {
    const at = await visiblePointOf(second);
    await page.mouse.click(at.x, at.y, { button: 'right' });
    const cardMenu = page.getByRole('menu', { name: 'Taiga' });
    await expect(cardMenu).toBeVisible();
    await expect(popOut(page)).toHaveCount(0);
    await cardMenu.getByRole('menuitem', { name: t('CardMenu.drawArrow'), exact: true }).click();
    await expect(cardMenu).toBeHidden();
  });

  await test.step('a click on the other land picks it as the target', async () => {
    await clickCard(page, first);
    await expect(game.logLine(`${me} points from their Taiga to their Taiga.`)).toHaveCount(1, { timeout: 15_000 });
    await expectTapped(second, false);
    // The click that picked the target opened no pop-out on it (it is a pick, not a left-click-mode click).
    await expect(popOut(page)).toHaveCount(0);
  });

  await test.step('drawing the arrow tapped nothing (checked after a right-drag tap the server must apply)', async () => {
    const pool = await readPool(page);
    const at = await visiblePointOf(second);
    await page.mouse.move(at.x, at.y);
    await page.mouse.down({ button: 'right' });
    await page.mouse.move(at.x + 12, at.y, { steps: 3 });
    await expect(popOut(page)).toBeVisible();
    const green = popOutOption(page, 'Green');
    const target = await centerOf(green);
    await page.mouse.move(target.x, target.y, { steps: 4 });
    await expect(green).toHaveAttribute('data-highlighted', 'true');
    await page.mouse.up({ button: 'right' });
    await expect(popOut(page)).toHaveCount(0);
    await expectTapped(second, true);
    await expectPool(page, { Red: pool.Red, Green: pool.Green + 1 });
    await expectTapped(first, false);
  });

  await game.leaveGame();
});

// Left-click mode: a right-button drag from a land draws an arrow and opens no menu, on every OS (#725). Linux and macOS
// raise contextmenu when the right button goes down; useArrowDrag eats it at the press and opens the card menu itself
// only for a right-click that never moved.
test('left-click mode: a right-drag from a land draws an arrow; a still right-click opens the card menu', async ({ newContext }) => {
  test.setTimeout(120_000);
  const { page, game, me } = await soloTaigaGame(newContext);
  const [first, second] = [game.cardsOnBoard().nth(0), game.cardsOnBoard().nth(1)];
  const cardMenu = page.getByRole('menu', { name: 'Taiga' });

  await test.step('the right-drag draws the arrow', async () => {
    const from = await visiblePointOf(first);
    const to = await visiblePointOf(second);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down({ button: 'right' });
    await expect(cardMenu).toHaveCount(0);
    await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 });
    await page.mouse.move(to.x, to.y, { steps: 4 });
    await page.mouse.up({ button: 'right' });
    await expect(game.logLine(`${me} points from their Taiga to their Taiga.`)).toHaveCount(1, { timeout: 15_000 });
    await expect(cardMenu).toHaveCount(0);
    await expectTapped(first, false);
  });

  await test.step('a still right-click opens the card menu once, on release', async () => {
    // The arrow now ends on this card's centre and takes presses itself: wait for it, so the point picked is clear of it.
    await expect(page.getByTestId(/^arrow-\d+$/)).toHaveCount(1);
    const at = await visiblePointOf(second);
    await page.mouse.move(at.x, at.y);
    await page.mouse.down({ button: 'right' });
    await expect(cardMenu).toHaveCount(0);
    await page.mouse.up({ button: 'right' });
    await expect(cardMenu).toBeVisible();
    await expect(cardMenu).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(cardMenu).toBeHidden();
  });

  await game.leaveGame();
});

test('left-click mode: a middle-button hold on a land shows the big preview, never a tap', async ({ newContext }) => {
  test.setTimeout(240_000);
  const { page, game } = await soloTaigaGame(newContext);
  const land = game.cardsOnBoard().nth(0);
  const bigPreview = page.getByTestId('big-card-preview');
  const pool = await readPool(page);

  await test.step('the hold shows the preview until release', async () => {
    const at = await visiblePointOf(land);
    await page.mouse.move(at.x, at.y);
    await page.mouse.down({ button: 'middle' });
    await expect(bigPreview).toBeVisible();
    await page.mouse.up({ button: 'middle' });
    await expect(bigPreview).toBeHidden();
  });

  await test.step('the hold did not tap the land or add mana', async () => {
    await tapForColor(page, game.cardsOnBoard().nth(1), 'Red');
    await expectPool(page, { Red: pool.Red + 1, Green: pool.Green });
    await expectTapped(land, false);
  });

  await game.leaveGame();
});

test('middle-drag mode: a still middle hold on a land shows the big preview, moving swaps it for the pop-out', async ({ newContext }) => {
  test.setTimeout(240_000);
  const { page, game } = await soloTaigaGame(newContext, { mode: 'middleDrag' });
  const land = game.cardsOnBoard().nth(0);
  const bigPreview = page.getByTestId('big-card-preview');
  const pool = await readPool(page);

  await test.step('hold, move, back to the press point, release', async () => {
    const at = await visiblePointOf(land);
    await page.mouse.move(at.x, at.y);
    await page.mouse.down({ button: 'middle' });
    await expect(bigPreview).toBeVisible();
    await expect(popOut(page)).toBeHidden();
    await page.mouse.move(at.x + 12, at.y, { steps: 3 });
    await expect(popOut(page)).toBeVisible();
    await expect(bigPreview).toBeHidden();
    // Back to the press point and release there: nothing is highlighted, so nothing is picked.
    await page.mouse.move(at.x, at.y, { steps: 3 });
    await expect(popOut(page).locator('[data-highlighted]')).toHaveCount(0);
    await page.mouse.up({ button: 'middle' });
    await expect(popOut(page)).toBeHidden();
    await expect(bigPreview).toBeHidden();
  });

  await test.step('the hold did not tap the land or add mana', async () => {
    const other = game.cardsOnBoard().nth(1);
    const at = await visiblePointOf(other);
    await page.mouse.move(at.x, at.y);
    await page.mouse.down({ button: 'middle' });
    await page.mouse.move(at.x + 12, at.y, { steps: 3 });
    await expect(popOut(page)).toBeVisible();
    await highlightOption(page, 'Red');
    await page.mouse.up({ button: 'middle' });
    await expectTapped(other, true);
    await expectPool(page, { Red: pool.Red + 1, Green: pool.Green });
    await expectTapped(land, false);
  });

  await game.leaveGame();
});

test('a click or double-click on a dimmed card only closes the pop-out: it does not tap or play that card', async ({ newContext }) => {
  test.setTimeout(240_000);
  const { page, game } = await soloTaigaGame(newContext, { inHand: 1 });
  const [opened, dimmed] = [game.cardsOnBoard().nth(0), game.cardsOnBoard().nth(1)];
  const handTaiga = game.handCard('Taiga');
  const pool = await readPool(page);

  // A press that dismisses a pop-out is followed by a short window (RADIAL_AFTER_GESTURE_MS, 400 ms) in which a second
  // press still counts as part of it (a double-click's). Waiting it out lets the next step's press be its own, and gives
  // a regressed guard time to show what the press did: a pop-out opened on the pressed card would be up by then.
  const afterDismissal = async () => {
    await page.waitForTimeout(600);
    await expect(popOut(page)).toHaveCount(0);
  };

  const openOnFirst = async () => {
    await clickCard(page, opened);
    await expect(popOut(page)).toBeVisible();
    await expect(popOutDim(page)).toHaveAttribute('data-dimming', 'true');
  };

  await test.step('a click on the other land, dimmed: the pop-out closes and no pop-out opens on that land', async () => {
    await openOnFirst();
    await clickCard(page, dimmed);
    // Without the modal guard this click would open the dimmed land's own pop-out (or tap it, with the menu off).
    await afterDismissal();
  });

  await test.step('a double-click on the other land: still nothing (the second press is part of the dismissal)', async () => {
    await openOnFirst();
    await clickCard(page, dimmed, { clickCount: 2 });
    await afterDismissal();
  });

  await test.step('a double-click on a hand card, which would otherwise play it', async () => {
    await openOnFirst();
    await handTaiga.dblclick();
    await afterDismissal();
  });

  await test.step('after a tap the server must apply, the dimmed cards are as they were', async () => {
    await tapForColor(page, opened, 'Red');
    await expectPool(page, { Red: pool.Red + 1, Green: pool.Green });
    await expectTapped(dimmed, false);
    await expect(handCards(game)).toHaveCount(1);
    await expect(game.cardsOnBoard()).toHaveCount(2);
  });

  await test.step('control: once the pop-out is gone the same double-click plays the hand card', async () => {
    await handTaiga.dblclick();
    await expect(game.cardsOnBoard()).toHaveCount(3, { timeout: 15_000 });
    await expect(handCards(game)).toHaveCount(0);
  });

  await game.leaveGame();
});

/** One activation mode's own gesture, as a player makes it. Each starts with no button down and no pop-out. */
interface ModeGesture {
  mode: Exclude<RadialMode, 'off'>;
  /** Opens the land's pop-out; the press alone must not. */
  open: (page: Page, at: Point) => Promise<void>;
  /** With the option highlighted under the pointer: picks it. */
  pick: (page: Page) => Promise<void>;
  /** With an option highlighted: closes the pop-out without picking it. */
  cancel: (page: Page, at: Point) => Promise<void>;
}

/** Press on the land, drag past the threshold to open, release on an option to pick or back at the press to cancel. */
function dragGesture(mode: 'rightDrag' | 'middleDrag', button: 'right' | 'middle'): ModeGesture {
  return {
    mode,
    open: async (page, at) => {
      await page.mouse.move(at.x, at.y);
      await page.mouse.down({ button });
      await expect(popOut(page)).toHaveCount(0);
      await page.mouse.move(at.x + 12, at.y, { steps: 3 });
    },
    pick: (page) => page.mouse.up({ button }),
    cancel: async (page, at) => {
      await page.mouse.move(at.x, at.y, { steps: 3 });
      await expect(popOut(page).locator('[data-highlighted]')).toHaveCount(0);
      await page.mouse.up({ button });
    },
  };
}

const MODE_GESTURES: ModeGesture[] = [
  {
    mode: 'leftClick',
    open: async (page, at) => {
      await page.mouse.move(at.x, at.y);
      await page.mouse.down();
      await expect(popOut(page)).toHaveCount(0);
      await page.mouse.up();
    },
    pick: async (page) => {
      await page.mouse.down();
      await page.mouse.up();
    },
    cancel: (page) => page.keyboard.press('Escape'),
  },
  dragGesture('rightDrag', 'right'),
  dragGesture('middleDrag', 'middle'),
];

for (const { mode, open, pick, cancel } of MODE_GESTURES) {
  test(`${mode} mode: cancelling adds nothing, and each colour of a dual land can be picked`, async ({ newContext }) => {
    test.setTimeout(240_000);
    const { page, game } = await soloTaigaGame(newContext, { mode });
    const [first, second] = [game.cardsOnBoard().nth(0), game.cardsOnBoard().nth(1)];
    const pool = await readPool(page);

    const openOn = async (land: Locator): Promise<Point> => {
      const at = await visiblePointOf(land);
      await open(page, at);
      await expect(popOut(page)).toBeVisible();
      await expect(popOut(page).getByRole('menuitem')).toHaveCount(2);
      return at;
    };

    const pickColor = async (land: Locator, color: PoolColor) => {
      await openOn(land);
      await highlightOption(page, color);
      await pick(page);
      await expect(popOut(page)).toHaveCount(0);
      await expectTapped(land, true);
    };

    await test.step('cancel', async () => {
      const at = await openOn(first);
      await highlightOption(page, 'Green');
      await cancel(page, at);
      await expect(popOut(page)).toHaveCount(0);
      await expect(page.getByRole('menu')).toHaveCount(0);
    });

    await test.step('Red', async () => {
      await pickColor(second, 'Red');
      await expectPool(page, { Red: pool.Red + 1, Green: pool.Green });
      // The server applies commands in order: a tap sent by the cancelled gesture would show by now.
      await expectTapped(first, false);
    });

    await test.step('Green', async () => {
      await pickColor(first, 'Green');
      await expectPool(page, { Red: pool.Red + 1, Green: pool.Green + 1 });
    });

    await game.leaveGame();
  });
}

// Default mode and default settings (#734): a click with Ctrl or Cmd selects, as it does on a card without a pop-out.
for (const modifier of ['Control', 'Meta'] as const) {
  test(`left-click mode: ${modifier}-clicks select both lands and open no pop-out`, async ({ newContext }) => {
    test.setTimeout(240_000);
    const { page, game } = await soloTaigaGame(newContext);
    const [first, second] = [game.cardsOnBoard().nth(0), game.cardsOnBoard().nth(1)];
    const pool = await readPool(page);
    const modifiedClick = async (land: Locator) => {
      await page.keyboard.down(modifier);
      await clickCard(page, land);
      await page.keyboard.up(modifier);
      await expect(popOut(page)).toHaveCount(0);
    };

    await test.step('two modified clicks select both', async () => {
      await modifiedClick(first);
      await expect(first).toHaveAttribute('data-selected', 'true');
      await modifiedClick(second);
      await expect(first).toHaveAttribute('data-selected', 'true');
      await expect(second).toHaveAttribute('data-selected', 'true');
    });

    await test.step('Escape clears the selection', async () => {
      await page.keyboard.press('Escape');
      await expect(first).not.toHaveAttribute('data-selected', 'true');
      await expect(second).not.toHaveAttribute('data-selected', 'true');
    });

    await test.step('after a plain click opened a pop-out, a modified click closes it and still selects', async () => {
      await clickCard(page, first);
      await expect(popOut(page)).toBeVisible();
      await expect(second).not.toHaveAttribute('data-selected', 'true');
      await modifiedClick(second);
      await expect(first).toHaveAttribute('data-selected', 'true');
      await expect(second).toHaveAttribute('data-selected', 'true');
    });

    await test.step('the server moves both, and neither was tapped for mana', async () => {
      await expectPool(page, pool);
      await expectTapped(first, false);
      await expectTapped(second, false);
      await game.moveViaCardMenu(second, 'grave');
      await expect(game.cardsOnBoard()).toHaveCount(0, { timeout: 15_000 });
      await expect.poll(() => game.zoneStackCount('grave')).toBe(2);
    });

    await game.leaveGame();
  });
}

test('touch, left-click mode: a tap opens the pop-out and a tap on a colour picks it', async ({ newContext }) => {
  test.setTimeout(240_000);
  const { page, game } = await soloTaigaGame(newContext, { hasTouch: true });
  const pool = await readPool(page);
  const tapFor = async (land: Locator, color: PoolColor) => {
    const at = await visiblePointOf(land);
    await page.touchscreen.tap(at.x, at.y);
    await expect(popOut(page)).toBeVisible();
    const target = await centerOf(popOutOption(page, color));
    await page.touchscreen.tap(target.x, target.y);
    await expect(popOut(page)).toHaveCount(0);
    await expectTapped(land, true);
  };

  await tapFor(game.cardsOnBoard().nth(1), 'Red');
  await expectPool(page, { Red: pool.Red + 1, Green: pool.Green });
  await tapFor(game.cardsOnBoard().nth(0), 'Green');
  await expectPool(page, { Red: pool.Red + 1, Green: pool.Green + 1 });

  // The tapped land stays selected, and on touch the selection bar lies over the dock's Leave button.
  const clear = page.getByTestId('mobile-selection-bar').getByRole('button', { name: t('MobileSelectionActionBar.clear'), exact: true });
  await clear.click();
  await expect(clear).toHaveCount(0);
  await game.leaveGame();
});

test.describe('touch', () => {
  // Real touch input (CDP Input.dispatchTouchEvent), so the browser itself makes the pointer, touch and click events.
  test.skip(({ browserName }) => browserName !== 'chromium', 'Touch input is dispatched through the Chrome DevTools Protocol');

  test('left-click mode: a long press opens the pop-out, dragging onto a colour and lifting taps for it', async ({ newContext }) => {
    test.setTimeout(240_000);
    const { page, game } = await soloTaigaGame(newContext, { hasTouch: true });
    const land = game.cardsOnBoard().nth(0);
    const other = game.cardsOnBoard().nth(1);
    const pool = await readPool(page);
    const cdp = await page.context().newCDPSession(page);
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', at?: Point) => cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: at ? [{ x: at.x, y: at.y, id: 1, radiusX: 6, radiusY: 6, force: 0.5 }] : [],
    });

    await test.step('a hold released where it started opens the card menu, not a tap', async () => {
      const at = await visiblePointOf(other);
      await touch('touchStart', at);
      await expect(popOut(page)).toBeVisible();
      await touch('touchEnd');
      await expect(popOut(page)).toBeHidden();
      const cardMenu = page.getByRole('menu', { name: 'Taiga' });
      await expect(cardMenu).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(cardMenu).toBeHidden();
    });

    await test.step('hold, drag onto Green, lift', async () => {
      const at = await visiblePointOf(land);
      await touch('touchStart', at);
      await expect(popOut(page)).toBeVisible();
      const green = popOutOption(page, 'Green');
      const target = await centerOf(green);
      for (let step = 1; step <= 4; step++) {
        await touch('touchMove', { x: at.x + (target.x - at.x) * step / 4, y: at.y + (target.y - at.y) * step / 4 });
      }
      await expect(green).toHaveAttribute('data-highlighted', 'true');
      await touch('touchEnd');
      await expect(popOut(page)).toBeHidden();
      await expectTapped(land, true);
      await expectPool(page, { Red: pool.Red, Green: pool.Green + 1 });
      // The lift's click landed on nothing: no card menu, no second pop-out.
      await expect(page.getByRole('menu')).toHaveCount(0);
    });

    await test.step('the first hold tapped nothing', async () => {
      await expectTapped(other, false);
    });

    await game.leaveGame();
  });
});
