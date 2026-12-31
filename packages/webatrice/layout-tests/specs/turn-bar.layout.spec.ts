import { expect, test, type Page } from '@playwright/test';

import { openHarness, settle, type HarnessOptions } from '../fixtures/harness';

// With a mouse, too: whatever is in the turn bar and however wide the side panel is, the two turn actions stay fully
// in view, and everything else can be reached, by scrolling at most (#870).
const VIEWPORTS = [
  { width: 1024, height: 768 },
  { width: 1280, height: 720 },
  { width: 1366, height: 768 },
  { width: 1440, height: 900 },
];
const TURN_ACTIONS = ['next-phase-button', 'pass-turn-button'];

const BARS: { name: string; options: HarnessOptions; lasting?: boolean }[] = [
  { name: 'plain bar', options: { players: 2 } },
  { name: 'land plays and an effect', options: { players: 2, details: true }, lasting: true },
  { name: 'declare attackers', options: { players: 4, details: true, combat: 'attack' }, lasting: true },
  { name: 'declare blockers', options: { players: 4, details: true, combat: 'block' }, lasting: true },
  { name: 'stack, effect and layout switch', options: { players: 4, details: true, stack: true }, lasting: true },
  { name: 'controlled turn', options: { players: 2, details: true, control: true }, lasting: true },
];

interface BarReport {
  barRight: number;
  /** Right edge and whether the middle takes a click, before anything is scrolled. */
  actions: { id: string; left: number; right: number; clickable: boolean }[];
  /** Controls whose middle doesn't take a click even after scrolling to them as keyboard focus does. */
  unreachable: string[];
}

async function measure(page: Page): Promise<BarReport> {
  return page.getByTestId('turn-bar').evaluate((bar, actionIds) => {
    const takesClick = (el: Element) => {
      const box = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
    };
    const actions = actionIds.map((id) => {
      const el = bar.querySelector(`[data-testid="${id}"]`)!;
      const box = el.getBoundingClientRect();
      return { id, left: Math.round(box.left), right: Math.round(box.right), clickable: takesClick(el) };
    });
    const controls = [...bar.querySelectorAll('button:not([data-stop-phase])')];
    const unreachable = controls.flatMap((el) => {
      el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
      return takesClick(el) ? [] : [el.getAttribute('data-testid') ?? el.getAttribute('aria-label') ?? el.textContent ?? '?'];
    });
    return { barRight: Math.round(bar.getBoundingClientRect().right), actions, unreachable };
  }, TURN_ACTIONS);
}

for (const bar of BARS) {
  for (const panel of ['default', 'widest'] as const) {
    test(`${bar.name}, side panel ${panel}: the turn actions stay in view and the rest in reach`, async ({ page }, testInfo) => {
      await page.setViewportSize(VIEWPORTS[0]);
      await openHarness(page, bar.options);
      if (panel === 'widest') {
        await page.getByRole('separator', { name: 'Resize sidebar' }).focus();
        await page.keyboard.press('Home');
      }
      // Attack arrows are drawn over the bar and take clicks of their own; this is about the bar's layout.
      await page.addStyleTag({ content: '.game-arrow-overlay * { pointer-events: none !important; }' });
      await page.evaluate(() => document.fonts.ready);
      for (const viewport of VIEWPORTS) {
        const size = `${viewport.width}x${viewport.height}`;
        await page.setViewportSize(viewport);
        await settle(page);
        await page.getByTestId('turn-bar').screenshot({ path: testInfo.outputPath(`${size}.png`) });
        const report = await measure(page);
        for (const action of report.actions) {
          const where = `${size}: ${action.id} at ${action.left}-${action.right}, the bar ends at ${report.barRight}`;
          expect.soft(action.right, where).toBeLessThanOrEqual(report.barRight);
          expect.soft(action.clickable, where).toBe(true);
        }
        expect.soft(report.unreachable, `${size}: controls out of reach`).toEqual([]);
        if (bar.lasting) {
          await page.getByTestId('turn-bar').getByRole('button', { name: /effect/i }).click();
          await expect(page.getByRole('menu')).toBeVisible();
          await page.keyboard.press('Escape');
        }
      }
    });
  }
}

for (const panel of ['default', 'widest'] as const) {
  test(`the opened combat steps never cover the turn actions, side panel ${panel}`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await openHarness(page, { players: 2, details: true });
    if (panel === 'widest') {
      await page.getByRole('separator', { name: 'Resize sidebar' }).focus();
      await page.keyboard.press('Home');
      await settle(page);
    }
    const bar = page.getByTestId('turn-bar');
    await bar.locator('[data-phase-group="combat"]').hover();
    await expect(bar.getByRole('button', { name: 'Block', exact: true })).toBeVisible();
    for (const id of TURN_ACTIONS) {
      await page.getByTestId(id).click({ trial: true });
    }
  });
}
