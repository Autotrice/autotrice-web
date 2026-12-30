import { expect, test, type Page } from '@playwright/test';

import { openHarness, settle, type HarnessOptions } from '../fixtures/harness';

// With a mouse the turn bar doesn't scroll as a whole, so whatever is in it, the turn actions must keep their room
// beside the side panel (#870).
const VIEWPORTS = [
  { width: 1024, height: 768 },
  { width: 1280, height: 720 },
  { width: 1366, height: 768 },
  { width: 1440, height: 900 },
];

const BARS: { name: string; options: HarnessOptions }[] = [
  { name: 'plain bar', options: { players: 2 } },
  { name: 'land plays and an effect', options: { players: 2, details: true } },
  { name: 'land plays and an effect in combat', options: { players: 2, details: true, combat: 'attack' } },
  { name: 'everything at once', options: { players: 4, details: true, stack: true } },
];

/** The controls a mouse can't reach at their middle, or that stick out of the turn bar. */
async function outOfReach(page: Page, selector: string): Promise<string[]> {
  return page.locator('[data-testid="turn-bar"]').evaluate((bar, controls) => {
    const edge = bar.getBoundingClientRect();
    const found = [...bar.querySelectorAll(controls)];
    return found.length === 0 ? [`no ${controls}`] : found.flatMap((el) => {
      const box = el.getBoundingClientRect();
      const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
      const inside = box.left >= edge.left - 1 && box.right <= edge.right + 1;
      return inside && el.contains(hit)
        ? []
        : [`${el.getAttribute('data-testid') ?? el.getAttribute('aria-label')}: ${Math.round(box.left)}-${Math.round(box.right)}, `
          + `bar ends at ${Math.round(edge.right)}`];
    });
  }, selector);
}

for (const bar of BARS) {
  test(`${bar.name}: Next phase, Pass turn and the phases stay in reach of the mouse`, async ({ page }, testInfo) => {
    await page.setViewportSize(VIEWPORTS[0]);
    await openHarness(page, bar.options);
    await page.evaluate(() => document.fonts.ready);
    for (const viewport of VIEWPORTS) {
      const size = `${viewport.width}x${viewport.height}`;
      await page.setViewportSize(viewport);
      await settle(page);
      await page.getByTestId('turn-bar').screenshot({ path: testInfo.outputPath(`${size}.png`) });
      expect.soft(await outOfReach(page, '[data-testid="next-phase-button"], [data-testid="pass-turn-button"]'), size).toEqual([]);
      if (viewport.width >= 1280) {
        expect.soft(await outOfReach(page, '[data-testid="phase-bar"] :is([data-phase], [data-phase-group])'), size).toEqual([]);
      }
    }
  });
}

test('an effect in the bar is still in reach at 1280x720 and 1366x768', async ({ page }) => {
  await openHarness(page, { players: 2, details: true });
  for (const viewport of [{ width: 1280, height: 720 }, { width: 1366, height: 768 }]) {
    await page.setViewportSize(viewport);
    await settle(page);
    await page.getByTestId('turn-bar').getByRole('button', { name: /effect/i }).click();
    await expect(page.getByRole('menu')).toBeVisible();
    await page.keyboard.press('Escape');
  }
});
