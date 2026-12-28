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
  const buttons = [root, ...root.querySelectorAll('button')]
    .filter((el) => el.tagName === 'BUTTON' && !el.closest('[data-testid="combat-bar-detail"]'));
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

// A 12.9 inch iPad in landscape, less the status bar: the declare-blockers header used to wrap, so the bar covered an
// extra row of lands with mostly empty space (#772).
test.describe('large tablet combat bar header', () => {
  test.use({ viewport: { width: 1366, height: 992 }, hasTouch: true });

  for (const stack of [false, true]) {
    test(`combat=unblocked${stack ? ' with the stack panel' : ''}: the header stays on one row`, async ({ page }, testInfo) => {
      await openHarness(page, { players: 4, combat: 'unblocked', stack });
      await settle(page);
      await page.screenshot({ path: testInfo.outputPath('screen.png') });
      const ids = ['combat-attacker-count', 'combat-blocker-count', 'combat-confirm-blocks', 'block-taking', 'block-none',
        'block-hint', 'combat-collapse-toggle'];
      const centres = await Promise.all(ids.map(async (id) => {
        const box = (await page.getByTestId(id).boundingBox())!;
        return box.y + box.height / 2;
      }));
      expect(Math.max(...centres) - Math.min(...centres), `centres of ${ids.join(', ')}: ${centres.join(', ')}`).toBeLessThan(12);
      expect(await unusable(page, 'combat-bar')).toEqual([]);
    });
  }
});

const TABLET_COLLAPSE_VIEWPORTS = [
  { name: 'iPad Air portrait', width: 820, height: 1180 },
  { name: 'iPad Air landscape', width: 1180, height: 820 },
];

test.describe('tablet combat bar collapse', () => {
  for (const viewport of TABLET_COLLAPSE_VIEWPORTS) {
    test.describe(`${viewport.name} ${viewport.width}x${viewport.height}`, () => {
      test.use({ viewport: { width: viewport.width, height: viewport.height }, hasTouch: true });

      for (const combat of ['attack', 'block'] as const) {
        test(`combat=${combat}: collapse toggle is touch-sized and clears bottom-row lands`, async ({ page }) => {
          await openHarness(page, { players: 4, combat, stack: true });
          await settle(page);

          const bar = page.getByTestId('combat-bar');
          const toggle = page.getByTestId('combat-collapse-toggle');
          const expandedToggleBox = (await toggle.boundingBox())!;
          expect(expandedToggleBox.width).toBeGreaterThanOrEqual(40);
          expect(expandedToggleBox.height).toBeGreaterThanOrEqual(40);
          expect(await unusable(page, 'combat-collapse-toggle')).toEqual([]);

          await toggle.click();
          await expect(bar).toHaveAttribute('data-collapsed', 'true');
          await expect(page.getByTestId('combat-bar-detail')).toBeHidden();
          await expect(page.getByTestId('combat-collapsed-summary')).toBeVisible();

          const collapsedToggleBox = (await page.getByTestId('combat-collapse-toggle').boundingBox())!;
          expect(collapsedToggleBox.height).toBeGreaterThanOrEqual(40);
          const collapsedBarBox = (await bar.boundingBox())!;
          expect(collapsedBarBox.height).toBeLessThanOrEqual(54);

          await expectStackClear(page);
          expect(await overlap(page, 'combat-bar', 'board-tray-seat')).toBe(false);

          const landCheck = await page.evaluate(() => {
            const railEl = document.querySelector('[data-testid="action-rail"]')!;
            const ownCards = [...document.querySelectorAll('[data-card][data-zone="battlefield"][data-card-owner="1"]')];
            const cardMetrics = ownCards.map((el) => {
              const r = el.getBoundingClientRect();
              return { el, r, cy: r.top + r.height / 2 };
            });
            const maxCy = Math.max(...cardMetrics.map((m) => m.cy));
            const bottomRow = cardMetrics.filter((m) => m.cy >= maxCy - Math.max(m.r.height * 0.45, 24));
            const blockedByRail: string[] = [];
            const describe = (el: Element | null) => (el as HTMLElement | null)?.dataset.testid ?? el?.className ?? 'nothing';
            for (const { el, r } of bottomRow) {
              const xs = [0.2, 0.35, 0.5, 0.65, 0.8].map((t) => r.left + r.width * t);
              const ys = [0.2, 0.35, 0.5, 0.65, 0.8].map((t) => r.top + r.height * t);
              let hasClearPoint = false;
              let hitRail = false;
              const hits = new Set<string>();
              for (const x of xs) {
                for (const y of ys) {
                  const hit = document.elementFromPoint(x, y);
                  if (el.contains(hit)) {
                    hasClearPoint = true;
                    break;
                  }
                  if (railEl.contains(hit)) {
                    hitRail = true;
                  }
                  hits.add(describe(hit));
                }
                if (hasClearPoint) {
                  break;
                }
              }
              if (!hasClearPoint && hitRail) {
                const label = el.getAttribute('aria-label') ?? el.getAttribute('data-card-id') ?? 'card';
                blockedByRail.push(`${label} covered by ${[...hits].join(', ')}`);
              }
            }
            return { bottomRowCount: bottomRow.length, blockedByRail };
          });

          expect(landCheck.bottomRowCount, 'found Alex bottom-row lands').toBeGreaterThanOrEqual(6);
          expect(landCheck.blockedByRail, 'bottom-row lands stay tappable when collapsed').toEqual([]);

          await page.getByTestId('combat-collapse-toggle').click();
          await expect(bar).not.toHaveAttribute('data-collapsed');
          await expect(page.getByTestId('combat-bar-detail')).toBeVisible();
        });
      }
    });
  }
});
