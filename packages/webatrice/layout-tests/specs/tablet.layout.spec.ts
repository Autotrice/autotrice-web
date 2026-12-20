import { expect, test } from '@playwright/test';

import { openHarness, settle } from '../fixtures/harness';

// Tablet checks (#578): common tablets in both orientations, with touch, so `(pointer: coarse)` matches. Each test
// checks geometry (no sideways overflow, seats that don't overlap, finger-sized turn-bar controls) and attaches a
// screenshot, uploaded by CI, for a person to look over. Screenshots are not compared: fonts and rendering differ
// between runners, and the geometry checks are what fail a build.
const TABLETS = [
  { name: 'iPad Air portrait', width: 820, height: 1180 },
  { name: 'iPad Air landscape', width: 1180, height: 820 },
  { name: 'iPad Pro 12.9 portrait', width: 1024, height: 1366 },
  { name: 'iPad Pro 12.9 landscape', width: 1366, height: 1024 },
  { name: 'Android 10in portrait', width: 800, height: 1280 },
  { name: 'Android 10in landscape', width: 1280, height: 800 },
] as const;

/** Apple's minimum touch target is 44px; the turn bar's controls grow to 40px inside its 48px bar (#573). */
const MIN_TOUCH_TARGET_PX = 40;

for (const tablet of TABLETS) {
  test.describe(`${tablet.name} ${tablet.width}x${tablet.height}`, () => {
    test.use({ viewport: { width: tablet.width, height: tablet.height }, hasTouch: true });
    test.skip(({ browserName }) => browserName === 'firefox', 'Firefox has no touch emulation');

    for (const players of [2, 4]) {
      test(`${players} players: fits the screen, seats apart, finger-sized turn bar`, async ({ page }, testInfo) => {
        await openHarness(page, { players, stack: true, hand: 7 });
        await settle(page);

        const r = await page.evaluate((minTarget) => {
          const rect = (el: Element) => el.getBoundingClientRect();
          const seats = [...document.querySelectorAll('[data-battlefield-owner]')].map(rect);
          let seatOverlap = 0;
          for (let i = 0; i < seats.length; i++) {
            for (let j = i + 1; j < seats.length; j++) {
              const a = seats[i];
              const b = seats[j];
              seatOverlap += Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left) - 1)
                * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) - 1);
            }
          }
          const turnBar = document.querySelector('[data-testid="turn-bar"]');
          // The tap target is the button or the invisible ::after square TOUCH_HIT_* gives it, whichever is taller.
          // A control that takes no taps on touch (pointer-events: none, like an unset phase-stop dot) is skipped.
          const hitHeight = (b: Element) => {
            const after = getComputedStyle(b, '::after');
            const square = after.content !== 'none' && after.position === 'absolute' ? parseFloat(after.height) || 0 : 0;
            return Math.max(rect(b).height, square);
          };
          const smallControls = [...(turnBar?.querySelectorAll('button') ?? [])]
            .filter((b) => getComputedStyle(b).pointerEvents !== 'none')
            .map((b) => ({ label: b.getAttribute('aria-label') ?? b.textContent?.trim() ?? '', height: hitHeight(b) }))
            .filter((b) => b.height > 0 && b.height < minTarget);
          return {
            coarse: window.matchMedia('(pointer: coarse)').matches,
            overflowX: document.documentElement.scrollWidth - window.innerWidth,
            seats: seats.length,
            seatOverlap,
            turnBarVisible: turnBar != null && rect(turnBar).height > 0,
            smallControls,
          };
        }, MIN_TOUCH_TARGET_PX);

        await testInfo.attach('screenshot', { body: await page.screenshot(), contentType: 'image/png' });

        expect(r.coarse, 'touch emulation makes the pointer coarse').toBe(true);
        expect(r.overflowX, 'no sideways scrolling of the page').toBeLessThanOrEqual(1);
        expect(r.seats).toBe(players);
        expect(r.seatOverlap, 'seat boards do not overlap').toBe(0);
        expect(r.turnBarVisible).toBe(true);
        expect(r.smallControls, `turn-bar controls under ${MIN_TOUCH_TARGET_PX}px`).toEqual([]);
      });
    }
  });
}
