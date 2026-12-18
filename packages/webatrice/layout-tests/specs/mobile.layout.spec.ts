import { expect, test } from '@playwright/test';

import { openHarness } from '../fixtures/harness';

// Phone-sized viewports where the tray has to fit a full hand.
const PHONES = [
  { width: 375, height: 667 },
  { width: 390, height: 844 },
  { width: 412, height: 915 },
];

for (const viewport of PHONES) {
  test(`${viewport.width}x${viewport.height}: the tray fits a full hand`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await openHarness(page, { players: 4, as: 'player' });

    // Nothing spills past the screen.
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow, 'horizontal overflow').toBeLessThanOrEqual(1);

    // A full seven-card hand fits without horizontal scrolling.
    const hand = page.locator('[data-testid^="hand-zone-"]').first();
    await expect(hand.locator('[data-card]')).toHaveCount(7);
    const handFits = await hand.evaluate((el) => el.scrollWidth <= el.clientWidth + 1);
    expect(handFits, '7-card hand fits').toBe(true);

    // The pile chips row reflows below the hand instead of narrowing it.
    const handBox = await hand.boundingBox();
    const pilesBox = await page.getByTestId('tray-piles').boundingBox();
    expect(handBox).not.toBeNull();
    expect(pilesBox).not.toBeNull();
    expect(pilesBox!.y).toBeGreaterThanOrEqual(handBox!.y + handBox!.height - 1);
  });
}
