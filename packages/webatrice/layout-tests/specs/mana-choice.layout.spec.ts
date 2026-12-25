import { expect, test, type Locator, type Page } from '@playwright/test';

import { openHarness, settle, type ScryfallStubCard } from '../fixtures/harness';

// A mana choice on a short phone, with a spell on the stack (#749): every option of the choice and Resolve must be on
// screen and take the tap at the same time. A choice is asked two ways: tapping one land opens the tap menu on the card,
// and tapping several together asks each in a required pop-out, which stays until it is answered or skipped. Runs in the
// CI "Tablet layout" job (`test:layout:tablet`).

// Forest: the local seat has two untapped copies to tap together.
const LAND = 'Forest';

const land = (oracle: string): ScryfallStubCard => ({
  object: 'card',
  id: '00000000-0000-4000-8000-00000000a749',
  name: LAND,
  layout: 'normal',
  mana_cost: '',
  cmc: 0,
  type_line: 'Land',
  oracle_text: oracle,
  colors: [],
  color_identity: [],
});

const ONE_OF_FIVE = land('{T}: Add one mana of any color.');
const PER_MANA = land('{T}: Add three mana in any combination of {W}, {U}, {B}, {R}, and/or {G}.');

const CHOICES = [
  // Five colours.
  { name: 'tap menu', card: ONE_OF_FIVE, together: false, options: 5 },
  // Five colours, Skip and Skip all.
  { name: 'required pop-out', card: ONE_OF_FIVE, together: true, options: 7 },
  // The tallest one: its caption also has a slot for each mana.
  { name: 'required pop-out, one colour per mana', card: PER_MANA, together: true, options: 7 },
] as const;

const PHONES = [
  { width: 375, height: 553 },
  { width: 390, height: 550 },
  { width: 890, height: 540 },
] as const;

const popOut = (page: Page) => page.getByRole('menu', { name: 'Card actions', exact: true });

/**
 * Taps one land, or all the local seat's copies of it together, from the card menu. The cards are reached by event
 * because the stack panel can lie over them on a short phone.
 */
async function openChoice(page: Page, card: ScryfallStubCard, together: boolean): Promise<void> {
  const cardData = page.waitForResponse(async (response) => response.url().startsWith('https://api.scryfall.com/cards/')
    && (await response.text().catch(() => '')).includes(card.id));
  await openHarness(page, { players: 4, stack: true, manual: true, scryfallCards: [card] });
  await cardData;
  const lands = page.locator(`[data-card][data-zone="battlefield"][data-card-owner="1"][aria-label="${LAND}"]`);
  // The card data's arrival and the seat learning the card is a land are a render apart, and a Tap in between is a
  // plain tap; the next one asks.
  await expect(async () => {
    await page.keyboard.press('Escape');
    if (together) {
      for (const copy of await lands.all()) {
        if (await copy.getAttribute('aria-selected') !== 'true') {
          const press = { button: 0, ctrlKey: true, pointerId: 1, pointerType: 'mouse', isPrimary: true, bubbles: true };
          await copy.dispatchEvent('pointerdown', press);
          await copy.dispatchEvent('pointerup', press);
        }
      }
    }
    if (together) {
      await expect(lands.and(page.locator('[aria-selected="true"]'))).toHaveCount(2, { timeout: 2_000 });
    }
    await lands.first().dispatchEvent('contextmenu', { button: 2, clientX: 120, clientY: 160 });
    await page.getByRole('menuitem', { name: /^Tap\b/ }).click({ timeout: 2_000 });
    await expect(popOut(page)).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  await settle(page);
}

/** What is on top at the middle and near each side of `control`, when that is not the control itself. */
const covered = (control: Locator) => control.evaluate((el) => {
  const box = el.getBoundingClientRect();
  const points = [
    [box.left + box.width / 2, box.top + box.height / 2],
    [box.left + 4, box.top + box.height / 2], [box.right - 4, box.top + box.height / 2],
    [box.left + box.width / 2, box.top + 4], [box.left + box.width / 2, box.bottom - 4],
  ];
  return points
    .map(([x, y]) => document.elementFromPoint(x, y))
    .filter((hit) => !el.contains(hit))
    .map((hit) => `${el.getAttribute('aria-label') ?? el.textContent} under `
      + `${(hit as HTMLElement | null)?.dataset.testid ?? hit?.getAttribute('aria-label') ?? hit?.className ?? 'nothing'}`);
});

test.use({ reducedMotion: 'reduce', hasTouch: true });
test.skip(({ browserName }) => browserName === 'firefox', 'Firefox has no touch emulation');

for (const viewport of PHONES) {
  test.describe(`${viewport.width}x${viewport.height}`, () => {
    test.use({ viewport });

    for (const { name, card, together, options } of CHOICES) {
      test(`${name}: the choice and Resolve can both be reached`, async ({ page }, testInfo) => {
        await openChoice(page, card, together);
        await page.screenshot({ path: testInfo.outputPath('screen.png') });
        const items = popOut(page).getByRole('menuitem');
        await expect(items).toHaveCount(options);
        for (const item of await items.all()) {
          await expect(item).toBeInViewport({ ratio: 1 });
          expect.soft(await covered(item)).toEqual([]);
        }
        const resolve = page.getByTestId('stack-resolve');
        await expect(resolve).toBeInViewport({ ratio: 1 });
        expect.soft(await covered(resolve)).toEqual([]);
        await resolve.click({ trial: true });
        // The caption takes no pointer events, so it is checked by its box: it must not hide Resolve either.
        const caption = page.getByTestId('radial-menu-step-caption');
        if (await caption.count() > 0) {
          const [a, b] = [(await caption.boundingBox())!, (await resolve.boundingBox())!];
          expect(a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height).toBe(false);
        }
      });
    }
  });
}
