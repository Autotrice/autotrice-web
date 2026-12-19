import { expect, test } from '@playwright/test';

import { openHarness } from '../fixtures/harness';

// Tablets and the unfolded foldable iPhone, plus a desktop reference.
const VIEWPORTS = [
  { name: 'foldable wide', width: 890, height: 626, touch: true },
  { name: 'foldable upright', width: 626, height: 790, touch: true },
  { name: 'iPad portrait', width: 820, height: 1180, touch: true },
  { name: 'iPad landscape', width: 1180, height: 820, touch: true },
  { name: 'iPad mini landscape', width: 1133, height: 744, touch: true },
  { name: 'desktop', width: 1920, height: 1080, touch: false },
] as const;

for (const vp of VIEWPORTS) {
  test.describe(`stack panel, ${vp.name} ${vp.width}x${vp.height}`, () => {
    test.use({ viewport: { width: vp.width, height: vp.height }, hasTouch: vp.touch, isMobile: vp.touch && vp.width < 768 });
    test.skip(({ browserName }) => browserName === 'firefox' && vp.touch, 'Firefox has no mobile emulation');

    for (const players of [2, 3, 4]) {
      test(`${players} players: the stack covers no opponent's seat and no control outside it`, async ({ page }) => {
        await openHarness(page, { players, stack: true });
        const r = await page.evaluate(() => {
          const panel = document.querySelector('[data-testid="shared-stack"]') as HTMLElement;
          const s = panel.getBoundingClientRect();
          const overlap = (b: DOMRect) =>
            Math.max(0, Math.min(s.right, b.right) - Math.max(s.left, b.left))
            * Math.max(0, Math.min(s.bottom, b.bottom) - Math.max(s.top, b.top));
          const opponents = [...document.querySelectorAll('[data-battlefield-owner]')]
            .filter((el) => el.getAttribute('data-battlefield-owner') !== '1')
            .map((el) => ({ owner: el.getAttribute('data-battlefield-owner'), area: overlap(el.getBoundingClientRect()) }))
            .filter((o) => o.area > 0);
          const covered = [...document.querySelectorAll('button')]
            .filter((b) => !panel.contains(b))
            .filter((b) => {
              const box = b.getBoundingClientRect();
              const x = box.left + box.width / 2;
              const y = box.top + box.height / 2;
              return box.width > 0 && x >= s.left && x <= s.right && y >= s.top && y <= s.bottom;
            })
            .map((b) => b.getAttribute('aria-label') ?? b.textContent?.trim() ?? '');
          return { opponents, covered };
        });
        expect(r.opponents, 'opponent battlefields under the stack panel').toEqual([]);
        expect(r.covered, 'controls under the stack panel').toEqual([]);
      });
    }
  });
}
