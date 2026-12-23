import { expect, test, type Page } from '@playwright/test';

import { openHarness, settle } from '../fixtures/harness';

// The floating action rail on boards too narrow to keep the stack panel's width free on both sides (#746), a short
// phone included: every control in it must be on screen and take the tap, with and without the stack panel. Runs in the
// CI "Tablet layout" job.

const VIEWPORTS = [
  { width: 375, height: 553 },
  { width: 390, height: 844 },
  { width: 626, height: 890 },
  { width: 820, height: 1180 },
];

const COMBAT = [
  { combat: 'attack', buttons: ['combat-confirm'] },
  { combat: 'block', buttons: ['combat-confirm-blocks'] },
  { combat: 'unblocked', buttons: ['combat-confirm-blocks', 'block-none'] },
] as const;

/** Each button of `scope` (itself included) that is outside the viewport, cut off by an ancestor, or under something else. */
const unusable = (page: Page, scope: string) => page.getByTestId(scope).evaluate((root) => {
  // Rows below the header scroll; a row scrolled out of view is reachable, so only the header and the bar count.
  const buttons = [root, ...root.querySelectorAll('button')].filter((el) => el.tagName === 'BUTTON').filter((b) => !b.closest('[data-testid="combat-bar-detail"]'));
  const describe = (el: Element | null) => (el as HTMLElement | null)?.dataset.testid ?? el?.className ?? 'nothing';
  return buttons.flatMap((button) => {
    const box = button.getBoundingClientRect();
    const points = [
      [box.left + box.width / 2, box.top + box.height / 2],
      [box.left + 3, box.top + box.height / 2], [box.right - 3, box.top + box.height / 2],
      [box.left + box.width / 2, box.top + 3], [box.left + box.width / 2, box.bottom - 3],
    ];
    const missed = points.map(([x, y]) => document.elementFromPoint(x, y)).filter((hit) => !button.contains(hit));
    const inside = box.width > 0 && box.left >= 0 && box.top >= 0
      && box.right <= innerWidth && box.bottom <= innerHeight;
    return inside && missed.length === 0 ? [] : [`${describe(button)} under ${missed.map(describe).join(', ')}`];
  });
});

const overlap = (page: Page, a: string, b: string) => page.evaluate(([first, second]) => {
  const [x, y] = [first, second].map((id) => document.querySelector(`[data-testid="${id}"]`)!.getBoundingClientRect());
  return x.left < y.right && y.left < x.right && x.top < y.bottom && y.top < x.bottom;
}, [a, b]);

async function expectStackClear(page: Page): Promise<void> {
  expect(await overlap(page, 'action-rail', 'shared-stack')).toBe(false);
  await expect(page.getByTestId('stack-resolve')).toBeInViewport({ ratio: 1 });
  // Resolve is disabled while a target is picked, so this looks at what is on top instead of clicking.
  expect(await unusable(page, 'stack-resolve')).toEqual([]);
}

for (const viewport of VIEWPORTS) {
  test.describe(`${viewport.width}x${viewport.height}`, () => {
    test.use({ viewport, hasTouch: true });

    for (const stack of [false, true]) {
      for (const { combat, buttons } of COMBAT) {
        test(`combat=${combat}${stack ? ' with the stack panel' : ''}: the confirm buttons can be tapped`, async ({ page }, testInfo) => {
          await openHarness(page, { players: 4, combat, stack });
          await settle(page);
          await page.screenshot({ path: testInfo.outputPath('screen.png') });
          for (const id of buttons) {
            await expect(page.getByTestId(id)).toBeInViewport({ ratio: 1 });
            await page.getByTestId(id).click({ trial: true });
          }
          expect(await unusable(page, 'combat-bar')).toEqual([]);
          if (stack) {
            await expectStackClear(page);
          }
        });
      }

      test(`target bar${stack ? ' with the stack panel' : ''}: every button can be tapped`, async ({ page }, testInfo) => {
        await openHarness(page, { players: 4, stack });
        await page.locator('[data-card][data-zone="battlefield"][data-card-owner="1"]').first().click({ button: 'right' });
        await page.getByRole('menuitem', { name: /arrow/i }).first().click();
        await expect(page.getByTestId('target-pick-bar')).toBeVisible();
        await settle(page);
        await page.screenshot({ path: testInfo.outputPath('screen.png') });
        expect(await unusable(page, 'target-pick-bar')).toEqual([]);
        if (stack) {
          await expectStackClear(page);
        }
      });
    }
  });
}
