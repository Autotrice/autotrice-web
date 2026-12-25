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
        await page.evaluate(() => document.fonts.ready);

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
          // The tap target is the button or the invisible ::after square TOUCH_HIT_* gives it (only on a positioned
          // button, which the square is placed over), whichever is bigger; its smaller side must reach the minimum.
          // A control that takes no taps on touch (pointer-events: none, like an unset phase-stop dot) is skipped.
          const hitSide = (b: Element) => {
            const box = rect(b);
            const after = getComputedStyle(b, '::after');
            const squared = after.content !== 'none' && after.position === 'absolute'
              && getComputedStyle(b).position !== 'static';
            const w = Math.max(box.width, squared ? parseFloat(after.width) || 0 : 0);
            const h = Math.max(box.height, squared ? parseFloat(after.height) || 0 : 0);
            return Math.min(w, h);
          };
          const measured = [...(turnBar?.querySelectorAll('button') ?? [])]
            .filter((b) => getComputedStyle(b).pointerEvents !== 'none' && rect(b).height > 0)
            .map((b) => ({
              el: b,
              testId: b.getAttribute('data-testid'),
              label: b.getAttribute('aria-label') ?? b.textContent?.trim() ?? '',
              side: hitSide(b),
              right: rect(b).right,
            }));
          const smallControls = measured.filter((b) => b.side < minTarget).map(({ label, side }) => ({ label, side }));
          const turnBarRight = turnBar ? rect(turnBar).right : window.innerWidth;
          // A control in a strip that scrolls sideways (the stack, or the whole bar on compact screens) can sit past
          // the edge on purpose: it is reached by scrolling. Anything else past the edge is cut off.
          const inScroller = (b: Element) => {
            for (let el = b.parentElement; el && el !== turnBar?.parentElement; el = el.parentElement) {
              const ox = getComputedStyle(el).overflowX;
              if ((ox === 'auto' || ox === 'scroll') && el.scrollWidth > el.clientWidth) {
                return true;
              }
            }
            return false;
          };
          // Past the turn bar's own right edge (in landscape the bar ends at the dock, not the screen).
          const offscreenControls = measured
            .filter((b) => b.right > Math.min(window.innerWidth, turnBarRight) + 1 && !inScroller(b.el))
            .map((b) => b.label);
          // Next phase and Pass are pinned in view even where the bar scrolls: no scroll exemption for them.
          const pinnedOffscreen = measured
            .filter((b) => b.testId === 'next-phase-button' || b.testId === 'pass-turn-button')
            .filter((b) => b.right > Math.min(window.innerWidth, turnBarRight) + 1)
            // Numbers in the failure say whether the bar overflows or the control is just past its edge.
            .map((b) => `${b.label}: right ${Math.round(b.right)}, bar right ${Math.round(turnBarRight)}, `
              + `bar overflow ${turnBar ? turnBar.scrollWidth - turnBar.clientWidth : 0}, window ${window.innerWidth}`);
          const routes = document.querySelector('.AppShell-routes');
          return {
            coarse: window.matchMedia('(pointer: coarse)').matches,
            overflowX: document.documentElement.scrollWidth - window.innerWidth,
            routesFound: routes != null,
            routesOverflowX: routes ? routes.scrollWidth - routes.clientWidth : 0,
            pinnedOffscreen,
            measuredCount: measured.length,
            measuredNextPhase: measured.some((b) => b.testId === 'next-phase-button'),
            measuredPass: measured.some((b) => b.testId === 'pass-turn-button'),
            offscreenControls,
            seats: seats.length,
            seatOverlap,
            turnBarVisible: turnBar != null && rect(turnBar).height > 0,
            smallControls,
          };
        }, MIN_TOUCH_TARGET_PX);

        // Saved to a file (not an in-memory body) so it lands in test-results for CI to upload.
        const shot = testInfo.outputPath('tablet.png');
        await page.screenshot({ path: shot });
        await testInfo.attach('screenshot', { path: shot, contentType: 'image/png' });

        expect(r.coarse, 'touch emulation makes the pointer coarse').toBe(true);
        expect(r.overflowX, 'no sideways scrolling of the page').toBeLessThanOrEqual(1);
        expect(r.seats).toBe(players);
        expect(r.seatOverlap, 'seat boards do not overlap').toBe(0);
        expect(r.routesFound, 'the app routes container exists').toBe(true);
        expect(r.routesOverflowX, 'no sideways scrolling inside the app').toBeLessThanOrEqual(1);
        expect(r.pinnedOffscreen, 'Next phase and Pass stay in view').toEqual([]);
        expect(r.turnBarVisible).toBe(true);
        expect(r.measuredCount, 'turn-bar controls were found and measured').toBeGreaterThanOrEqual(2);
        expect(r.measuredNextPhase, 'the Next phase button was measured').toBe(true);
        expect(r.measuredPass, 'the Pass button was measured').toBe(true);
        expect(r.offscreenControls, 'turn-bar controls past the right edge').toEqual([]);
        expect(r.smallControls, `turn-bar controls under ${MIN_TOUCH_TARGET_PX}px`).toEqual([]);
      });
    }
  });
}
