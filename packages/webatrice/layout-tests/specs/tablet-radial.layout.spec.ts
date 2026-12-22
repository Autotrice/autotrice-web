import { expect, test, type Locator, type Page } from '@playwright/test';

import { openHarness, settle, type ScryfallStubCard } from '../fixtures/harness';

// The card pop-out (#686, #704) on tablets (#690), with touch: a tap on a dual land opens it, with its options inside
// the play area and apart, in real layout (fonts, chip widths), next to the card and at every edge of the board; a tap
// on the dimmed board closes it. jsdom has no layout, so radialGeometry.edges.spec.ts checks the same rules with
// stubbed rects; this checks them as a browser lays them out. Runs in the CI "Tablet layout" job
// (`test:layout:tablet`), Chromium and WebKit.

const STOMPING_GROUND: ScryfallStubCard = {
  object: 'card',
  id: '00000000-0000-4000-8000-00000000a690',
  name: 'Stomping Ground',
  layout: 'normal',
  mana_cost: '',
  cmc: 0,
  type_line: 'Land — Mountain Forest',
  oracle_text: '({T}: Add {R} or {G}.)\nAs Stomping Ground enters, you may pay 2 life. If you don\'t, it enters tapped.',
  colors: [],
  color_identity: ['R', 'G'],
};

/** The gap the pop-out keeps from the play area's edge (`DEFAULT_RADIAL_SIZING.viewportMargin`), less a pixel of rounding. */
const EDGE_MARGIN_PX = 7;

const TABLETS = [
  { name: 'iPad Air portrait', width: 820, height: 1180 },
  { name: 'iPad Pro 12.9 landscape', width: 1366, height: 1024 },
  { name: 'Android 10in landscape', width: 1280, height: 800 },
] as const;

const popOut = (page: Page) => page.getByRole('menu', { name: 'Card actions', exact: true });
const options = (page: Page) => popOut(page).getByRole('menuitem');

/** Alex's (the local seat's) untapped Stomping Ground. */
const dualLand = (page: Page) => page.locator('[data-card][data-zone="battlefield"][data-card-owner="1"]')
  .filter({ has: page.locator('[title="Stomping Ground"]') })
  .first();

async function center(locator: Locator): Promise<{ x: number; y: number }> {
  const box = await locator.boundingBox();
  if (!box) {
    throw new Error('no bounding box');
  }
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/**
 * The harness board, once the dual land's card data has arrived: until then the client does not know it is a land, and
 * a tap on it is a plain tap.
 */
async function openBoard(page: Page): Promise<Locator> {
  const cardData = page.waitForResponse(async (response) => response.url().startsWith('https://api.scryfall.com/cards/')
    && (await response.text().catch(() => '')).includes(STOMPING_GROUND.id));
  await openHarness(page, { players: 2, scryfallCards: [STOMPING_GROUND] });
  await cardData;
  const land = dualLand(page);
  await expect(land).toBeVisible();
  await land.scrollIntoViewIfNeeded();
  await settle(page);
  return land;
}

/**
 * Taps the land until its pop-out opens. The card data's arrival (awaited in openBoard) and the seat learning the card is
 * a land are a render apart, and a tap in between is a plain tap; the next one opens the pop-out.
 */
async function tapOpen(page: Page, at: { x: number; y: number }): Promise<void> {
  await expect(async () => {
    await page.touchscreen.tap(at.x, at.y);
    await expect(popOut(page)).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 20_000 });
}

interface PopOutReport {
  names: string[];
  /** Options past the play area's margin, or past the viewport. */
  outside: string[];
  /** Pairs of options whose boxes overlap. */
  overlaps: number;
  /** Options covering the card the pop-out is for. */
  overCard: number;
}

async function popOutReport(page: Page, card: { left: number; top: number; width: number; height: number }): Promise<PopOutReport> {
  await expect(options(page)).toHaveCount(2);
  return popOut(page).evaluate((menu, { margin, card: c }) => {
    const board = document.querySelector('[data-game-board]')!.getBoundingClientRect();
    const left = Math.max(board.left, 0) + margin;
    const top = Math.max(board.top, 0) + margin;
    const right = Math.min(board.right, window.innerWidth) - margin;
    const bottom = Math.min(board.bottom, window.innerHeight) - margin;
    const items = [...menu.querySelectorAll('[role="menuitem"]')];
    const boxes = items.map((item) => item.getBoundingClientRect());
    const outside = boxes
      .filter((b) => b.left < left || b.top < top || b.right > right || b.bottom > bottom)
      .map((b) => `[${Math.round(b.left)},${Math.round(b.top)} → ${Math.round(b.right)},${Math.round(b.bottom)}]`
        + ` in [${Math.round(left)},${Math.round(top)} → ${Math.round(right)},${Math.round(bottom)}]`);
    const intersects = (a: DOMRect, b: { left: number; top: number; right: number; bottom: number }) =>
      Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
    let overlaps = 0;
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        overlaps += intersects(boxes[i], boxes[j]) ? 1 : 0;
      }
    }
    const cardBox = { left: c.left, top: c.top, right: c.left + c.width, bottom: c.top + c.height };
    return {
      names: items.map((item) => item.getAttribute('aria-label') ?? ''),
      outside,
      overlaps,
      overCard: boxes.filter((b) => intersects(b, cardBox)).length,
    };
  }, { margin: EDGE_MARGIN_PX, card });
}

test.use({ reducedMotion: 'reduce', hasTouch: true });
test.skip(({ browserName }) => browserName === 'firefox', 'Firefox has no touch emulation');

for (const tablet of TABLETS) {
  test.describe(`${tablet.name} ${tablet.width}x${tablet.height}`, () => {
    test.use({ viewport: { width: tablet.width, height: tablet.height } });

    test('a tap opens the dual land\'s pop-out in the play area; a tap on the dimmed board closes it', async ({ page }, testInfo) => {
      const land = await openBoard(page);
      const box = (await land.boundingBox())!;

      await tapOpen(page, { x: box.x + box.width / 2, y: box.y + box.height / 2 });
      const report = await popOutReport(page, { left: box.x, top: box.y, width: box.width, height: box.height });
      expect(report.names).toEqual(['Red', 'Green']);
      expect(report.outside, 'options past the play area').toEqual([]);
      expect(report.overlaps, 'overlapping options').toBe(0);
      expect(report.overCard, 'options covering the card').toBe(0);
      await expect(page.getByTestId('radial-menu-dim')).toHaveAttribute('data-dimming', 'true');

      await settle(page);
      const shot = testInfo.outputPath('tablet-popout.png');
      await page.screenshot({ path: shot });
      await testInfo.attach('screenshot', { path: shot, contentType: 'image/png' });

      // A tap on the dimmed board away from the card and the options (the board's bottom-left corner).
      const board = (await page.locator('[data-game-board]').boundingBox())!;
      await page.touchscreen.tap(Math.max(board.x, 0) + 4, Math.min(board.y + board.height, tablet.height) - 4);
      await expect(popOut(page)).toHaveCount(0);
    });

    test('at each edge and corner of the board the pop-out stays inside the play area', async ({ page }) => {
      const land = await openBoard(page);
      const at = await center(land);
      const box = (await land.boundingBox())!;
      const board = (await page.locator('[data-game-board]').boundingBox())!;
      const left = Math.max(board.x, 0);
      const top = Math.max(board.y, 0);
      const right = Math.min(board.x + board.width, tablet.width) - box.width;
      const bottom = Math.min(board.y + board.height, tablet.height) - box.height;
      // The card's rect as the pop-out reads it, moved flush against an edge (the tap itself stays on the real card).
      const spots: Record<string, { left: number; top: number }> = {
        'top-left': { left, top },
        'top': { left: (left + right) / 2, top },
        'top-right': { left: right, top },
        'right': { left: right, top: (top + bottom) / 2 },
        'bottom-right': { left: right, top: bottom },
        'bottom': { left: (left + right) / 2, top: bottom },
        'bottom-left': { left, top: bottom },
        'left': { left, top: (top + bottom) / 2 },
      };
      // The first open may need a second tap (see tapOpen); every later one must open on a single tap.
      await tapOpen(page, at);
      await page.keyboard.press('Escape');
      await expect(popOut(page)).toHaveCount(0);
      for (const [name, spot] of Object.entries(spots)) {
        const rect = { ...spot, width: box.width, height: box.height };
        await land.evaluate((el, r) => {
          el.getBoundingClientRect = () => new DOMRect(r.left, r.top, r.width, r.height);
        }, rect);
        await page.touchscreen.tap(at.x, at.y);
        await expect(popOut(page), name).toBeVisible();
        // The pop-out was laid out for the moved rect (its lit frame is drawn 2px around the card), not the real card.
        const frame = (await page.getByTestId('radial-menu-dim').boundingBox())!;
        expect(Math.abs(frame.x + 2 - rect.left), `${name}: frame left`).toBeLessThanOrEqual(1);
        expect(Math.abs(frame.y + 2 - rect.top), `${name}: frame top`).toBeLessThanOrEqual(1);
        const report = await popOutReport(page, rect);
        expect(report.outside, `${name}: options past the play area`).toEqual([]);
        expect(report.overlaps, `${name}: overlapping options`).toBe(0);
        expect(report.overCard, `${name}: options covering the card`).toBe(0);
        await page.keyboard.press('Escape');
        await expect(popOut(page), name).toHaveCount(0);
      }
    });
  });
}
