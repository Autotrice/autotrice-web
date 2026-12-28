import { expect, test, type CDPSession, type Page } from '@playwright/test';

import { openHarness, settle } from '../fixtures/harness';

// An unfolded foldable iPhone: about 1878x2670 device px at 3x. The shorter heights allow for Safari's toolbar.
const DUO = [
  { name: 'wide', width: 890, height: 626 },
  { name: 'wide with toolbar', width: 890, height: 540 },
  { name: 'upright', width: 626, height: 890 },
  { name: 'upright with toolbar', width: 626, height: 790 },
] as const;

const touchDevice = (width: number, height: number) => ({
  viewport: { width, height },
  deviceScaleFactor: 3,
  isMobile: true,
  hasTouch: true,
});

interface Point { x: number; y: number }

async function center(page: Page, selector: string, index = 0): Promise<Point> {
  const box = await page.locator(selector).nth(index).boundingBox();
  if (!box) {
    throw new Error(`no box for ${selector}`);
  }
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** A finger: down, several small moves, optional hold, up. */
async function touch(
  cdp: CDPSession,
  page: Page,
  from: Point,
  step: Point,
  steps: number,
  hold?: () => Promise<void>,
): Promise<void> {
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', at?: Point) => cdp.send('Input.dispatchTouchEvent', {
    type,
    touchPoints: at ? [{ x: at.x, y: at.y, id: 0 }] : [],
  });
  await send('touchStart', from);
  for (let i = 1; i <= steps; i++) {
    await send('touchMove', { x: from.x + step.x * i, y: from.y + step.y * i });
    await page.waitForTimeout(16);
  }
  await page.waitForTimeout(100);
  if (hold) {
    await hold();
  }
  await send('touchEnd');
  await page.waitForTimeout(300);
}

const HAND = '[data-testid^="hand-zone-"]';
const HAND_CARD = `${HAND} [data-card]`;

for (const vp of DUO) {
  test.describe(`foldable ${vp.name} ${vp.width}x${vp.height}`, () => {
    test.use(touchDevice(vp.width, vp.height));
    test.skip(({ browserName }) => browserName === 'firefox', 'Firefox has no mobile emulation');

    test('game: nothing spills sideways, turn actions and hand are usable', async ({ page }) => {
      await openHarness(page, { players: 4, stack: true });
      const r = await page.evaluate(() => {
        const box = (el: Element | null) => {
          if (!el) {
            return null;
          }
          const b = el.getBoundingClientRect();
          return { left: b.left, top: b.top, right: b.right, bottom: b.bottom, width: b.width, height: b.height };
        };
        const buttonByText = (text: string) =>
          [...document.querySelectorAll('button')].find((b) => b.textContent?.trim().startsWith(text)) ?? null;
        const routes = document.querySelector('.AppShell-routes') as HTMLElement;
        const hand = document.querySelector('[data-testid^="hand-zone-"]') as HTMLElement;
        const firstCard = hand.querySelector('[data-card]');
        const tray = [...document.querySelectorAll('[data-testid="board-tray"] [role="group"] button')] as HTMLElement[];
        const own = document.querySelector('[data-battlefield-owner="1"]');
        return {
          docWidth: document.documentElement.scrollWidth,
          screenWidth: innerWidth,
          screenHeight: innerHeight,
          routesOverflow: [routes.scrollWidth - routes.clientWidth, routes.scrollHeight - routes.clientHeight],
          next: box(buttonByText('Next phase')),
          pass: box(buttonByText('Pass')),
          turnBarText: document.querySelector('[data-testid="turn-bar"]')?.textContent ?? '',
          turnBarStack: document.querySelector('[data-testid="turn-bar"] [role="group"][aria-label="Stack"]') != null,
          hand: box(hand),
          firstCard: box(firstCard),
          tray: tray.map((b) => ({
            text: b.textContent ?? '',
            box: box(b)!,
            clipped: b.scrollHeight > b.clientHeight + 1 || b.scrollWidth > b.clientWidth + 1,
          })),
          stack: box(document.querySelector('[data-testid="shared-stack"]')),
          own: box(own),
        };
      });
      expect(r.docWidth, 'page no wider than the screen').toBeLessThanOrEqual(r.screenWidth);
      expect(r.routesOverflow, 'nothing scrolls behind the page').toEqual([0, 0]);
      for (const key of ['next', 'pass'] as const) {
        const b = r[key]!;
        expect(b, key).not.toBeNull();
        expect(b.left, `${key} left`).toBeGreaterThanOrEqual(0);
        expect(b.right, `${key} right`).toBeLessThanOrEqual(r.screenWidth);
        expect(b.bottom, `${key} bottom`).toBeLessThanOrEqual(r.screenHeight);
      }
      expect(r.turnBarStack, 'the turn bar leaves the stack to the stack panel').toBe(false);
      expect(r.turnBarText).not.toMatch(/Shift\+|Ctrl\+/);
      expect(r.hand!.width, 'hand scroller width').toBeGreaterThanOrEqual(160);
      const visibleArt = Math.min(r.firstCard!.right, r.hand!.right) - Math.max(r.firstCard!.left, r.hand!.left);
      expect(visibleArt, 'first hand card shows its art').toBeGreaterThanOrEqual(40);
      expect(r.firstCard!.top, 'hand card not cropped above').toBeGreaterThanOrEqual(r.hand!.top - 1);
      expect(r.firstCard!.bottom, 'hand card not cropped below').toBeLessThanOrEqual(r.hand!.bottom + 1);
      // Seven tray actions since #612 added Repeat token across both columns.
      expect(r.tray.length).toBe(7);
      for (const a of r.tray) {
        expect(a.text, 'no keyboard hint on a touch screen').not.toMatch(/Ctrl\+/);
        expect(a.clipped, `${a.text} fits its button`).toBe(false);
      }
      for (let i = 0; i < r.tray.length; i++) {
        for (let j = i + 1; j < r.tray.length; j++) {
          const a = r.tray[i].box;
          const b = r.tray[j].box;
          const overlap = a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
          expect(overlap, `${r.tray[i].text} / ${r.tray[j].text}`).toBe(false);
        }
      }
      const s = r.stack!;
      const o = r.own!;
      const w = Math.max(0, Math.min(s.right, o.right) - Math.max(s.left, o.left));
      const h = Math.max(0, Math.min(s.bottom, o.bottom) - Math.max(s.top, o.top));
      expect(w * h, 'the stack panel covers under half of your battlefield').toBeLessThan((o.width * o.height) / 2);
    });

    test('hand header: every item stays inside the hand column', async ({ page }) => {
      await openHarness(page, { players: 4, stack: true });
      const r = await page.evaluate(() => {
        const section = document.querySelector('section[aria-label="Your hand"]');
        const header = section?.querySelector('header');
        const sec = section!.getBoundingClientRect();
        return {
          section: { left: sec.left, right: sec.right },
          items: [...(header?.querySelectorAll('span, button') ?? [])].map((el) => {
            const b = el.getBoundingClientRect();
            return { text: (el.textContent ?? '').trim(), left: b.left, right: b.right, width: b.width };
          }).filter((i) => i.width > 0),
        };
      });
      expect(r.items.length).toBeGreaterThan(0);
      for (const i of r.items) {
        expect(i.left, `${i.text} starts inside the hand column`).toBeGreaterThanOrEqual(r.section.left - 1);
        expect(i.right, `${i.text} ends inside the hand column`).toBeLessThanOrEqual(r.section.right + 1);
      }
    });

    for (const as of ['player', 'spectator'] as const) {
      test(`turn bar (${as}): the dock toggle is fully visible and receives taps`, async ({ page }) => {
        await openHarness(page, { players: 4, stack: true, as });
        const toggle = page.getByTestId('mobile-dock-toggle');
        await expect(toggle).toBeVisible();
        const r = await page.evaluate(() => {
          const el = document.querySelector('[data-testid="mobile-dock-toggle"]')!;
          const b = el.getBoundingClientRect();
          const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
          return { left: b.left, right: b.right, vw: window.innerWidth, hitsToggle: !!hit && el.contains(hit) };
        });
        expect(r.left).toBeGreaterThanOrEqual(0);
        expect(r.right, 'inside the viewport').toBeLessThanOrEqual(r.vw);
        expect(r.hitsToggle, 'nothing is drawn over the toggle centre').toBe(true);
        if (as === 'player') {
          const active = await page.getByTestId('turn-bar-active').boundingBox();
          expect(active!.x + active!.width, 'the turn badge stays on screen').toBeLessThanOrEqual(r.vw);
        }
      });
    }

    if (vp.width === 890) {
      test('turn bar: every button is reachable and tappable', async ({ page }) => {
        await openHarness(page, { players: 4, stack: true });
        const r = await page.evaluate(() => {
          const bar = document.querySelector('[data-testid="turn-bar"]') as HTMLElement;
          const barRect = bar.getBoundingClientRect();
          const barLeft = Math.max(0, barRect.left);
          const barRight = Math.min(window.innerWidth, barRect.right);
          const labelOf = (el: Element) =>
            el.getAttribute('aria-label') ?? el.getAttribute('data-testid') ?? (el.textContent ?? '').trim();
          const pinnedIds = new Set(['mobile-dock-toggle', 'next-phase-button', 'pass-turn-button']);
          const measure = (el: Element) => {
            const b = el.getBoundingClientRect();
            const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
            return { name: labelOf(el), left: b.left, right: b.right, width: b.width, hits: !!hit && el.contains(hit) };
          };
          // Skip touch-disabled controls (pointer-events: none), such as unset phase-stop dots.
          const interactive = [...bar.querySelectorAll('button')]
            .filter((el) => getComputedStyle(el).pointerEvents !== 'none' && el.getBoundingClientRect().width > 0);
          const maxScroll = Math.max(0, bar.scrollWidth - bar.clientWidth);
          const buttons = interactive.map((el) => {
            const testId = el.getAttribute('data-testid') ?? '';
            const pinned = pinnedIds.has(testId);
            bar.scrollLeft = 0;
            let state = measure(el);
            if (!pinned && !state.hits && maxScroll > 0) {
              // Scroll just enough to move the button into the unobstructed left edge of the scrolling bar.
              bar.scrollLeft = Math.min(maxScroll, Math.max(0, state.left - barLeft - 8));
              state = measure(el);
            }
            return { ...state, pinned };
          });
          bar.scrollLeft = 0;
          return { barLeft, barRight, vw: window.innerWidth, buttons };
        });
        expect(r.buttons.length).toBeGreaterThan(8);
        for (const b of r.buttons) {
          expect(b.left, `${b.name} starts in view`).toBeGreaterThanOrEqual(b.pinned ? 0 : r.barLeft - 1);
          expect(b.right, `${b.name} ends in view`).toBeLessThanOrEqual(b.pinned ? r.vw : r.barRight + 1);
          expect(b.hits, `${b.name} is not covered`).toBe(true);
        }
      });
    }

    test('keyboard shortcuts stay available to assistive technology', async ({ page }) => {
      await openHarness(page, { players: 4, stack: true });
      await expect(page.getByTestId('next-phase-button')).toHaveAttribute('aria-keyshortcuts', /.+/);
    });

    for (const route of ['home', 'room', 'deck'] as const) {
      test(`${route}: fits the screen and nothing behind it scrolls`, async ({ page }) => {
        await openHarness(page, { route, players: 4 });
        await page.waitForTimeout(3000);
        await settle(page);
        const r = await page.evaluate(() => {
          const routes = document.querySelector('.AppShell-routes') as HTMLElement;
          return {
            docWidth: document.documentElement.scrollWidth,
            screenWidth: innerWidth,
            routes: [routes.scrollWidth - routes.clientWidth, routes.scrollHeight - routes.clientHeight],
          };
        });
        expect(r.docWidth).toBeLessThanOrEqual(r.screenWidth);
        expect(r.routes).toEqual([0, 0]);
      });
    }
  });
}

test.describe('nav rail on a short screen', () => {
  test.use(touchDevice(626, 420));
  test.skip(({ browserName }) => browserName === 'firefox', 'Firefox has no mobile emulation');

  test('scrolls inside itself instead of the page behind it', async ({ page }) => {
    await openHarness(page, { route: 'home', players: 4 });
    await page.waitForTimeout(2000);
    const r = await page.evaluate(() => {
      const routes = document.querySelector('.AppShell-routes') as HTMLElement;
      const rail = document.querySelector('nav') as HTMLElement;
      return {
        routes: [routes.scrollWidth - routes.clientWidth, routes.scrollHeight - routes.clientHeight],
        railOverflows: rail.scrollHeight > rail.clientHeight,
        railScrolls: getComputedStyle(rail).overflowY,
      };
    });
    expect(r.routes).toEqual([0, 0]);
    expect(r.railOverflows, 'the rail needs more height than this screen has').toBe(true);
    expect(r.railScrolls).toBe('auto');
  });
});

test.describe('touch gestures on the unfolded foldable', () => {
  test.use(touchDevice(890, 626));
  test.skip(({ browserName }) => browserName !== 'chromium', 'Real touch input goes through the Chrome DevTools protocol');

  test('swiping along the hand scrolls it and starts no drag', async ({ page }) => {
    await openHarness(page, { players: 4, stack: true, hand: 14 });
    const cdp = await page.context().newCDPSession(page);
    const overflow = await page.locator(HAND).evaluate((el) => el.scrollWidth - el.clientWidth);
    expect(overflow, 'the hand must overflow for a swipe to scroll it').toBeGreaterThan(0);
    const before = await page.locator(HAND).evaluate((el) => el.scrollLeft);
    const from = await center(page, HAND_CARD, 1);
    await touch(cdp, page, from, { x: -14, y: 0 }, 10);
    const after = await page.locator(HAND).evaluate((el) => el.scrollLeft);
    expect(after).toBeGreaterThan(before);
    const hidden = await page.locator(HAND_CARD).evaluateAll((els) => els.filter((e) => getComputedStyle(e).opacity === '0').length);
    expect(hidden, 'no card was picked up').toBe(0);
  });

  test('dragging a hand card upward starts a drag', async ({ page }) => {
    await openHarness(page, { players: 4, stack: true });
    const cdp = await page.context().newCDPSession(page);
    const from = await center(page, HAND_CARD, 1);
    let picked = -1;
    await touch(cdp, page, from, { x: 0, y: -14 }, 10, async () => {
      picked = await page.locator(HAND_CARD).evaluateAll((els) => els.filter((e) => getComputedStyle(e).opacity === '0').length);
    });
    expect(picked, 'the dragged card leaves the hand while the finger is down').toBe(1);
    const scrolled = await page.locator(HAND).evaluate((el) => el.scrollLeft);
    expect(scrolled).toBe(0);
  });

  test('swiping a zone dialog scrolls it', async ({ page }) => {
    await openHarness(page, { players: 4, stack: true, grave: 60 });
    await page.locator('[data-pile-count="60"]').tap();
    const body = page.locator('[role="dialog"] .overflow-auto').first();
    await expect(body).toBeVisible();
    await settle(page);
    const info = await body.evaluate((el) => el.scrollHeight - el.clientHeight);
    expect(info, 'the dialog must overflow for a swipe to scroll it').toBeGreaterThan(0);
    const cdp = await page.context().newCDPSession(page);
    const from = await center(page, '[role="dialog"] .overflow-auto [data-card-id]', 3);
    const before = await body.evaluate((el) => el.scrollTop);
    await touch(cdp, page, from, { x: 0, y: -16 }, 10);
    expect(await body.evaluate((el) => el.scrollTop)).toBeGreaterThan(before);
    expect(await page.locator('[role="dialog"] .overflow-auto [data-card-id]').evaluateAll(
      (els) => els.filter((e) => getComputedStyle(e).opacity === '0').length,
    ), 'no card was picked up').toBe(0);
  });

  test('swiping the stack list scrolls it; a sideways drag still picks a card up', async ({ page }) => {
    await openHarness(page, { players: 4, stack: true });
    const list = page.locator('[data-testid="shared-stack"] [role="listbox"]');
    expect(await list.evaluate((el) => el.scrollHeight - el.clientHeight), 'the stack list must overflow').toBeGreaterThan(0);
    const cdp = await page.context().newCDPSession(page);
    const card = '[data-testid="shared-stack"] [data-card]';
    // The first card is taller than the visible list, so aim at its visible top.
    const grab = async (): Promise<Point> => {
      const box = (await list.boundingBox())!;
      return { x: box.x + box.width / 2, y: box.y + 40 };
    };
    const from = await grab();
    const before = await list.evaluate((el) => el.scrollTop);
    await touch(cdp, page, from, { x: 0, y: -14 }, 8);
    expect(await list.evaluate((el) => el.scrollTop)).toBeGreaterThan(before);
    expect(await page.locator(card).evaluateAll((els) => els.filter((e) => e.className.includes('opacity-30')).length)).toBe(0);

    await list.evaluate((el) => {
      el.scrollTop = 0;
    });
    await settle(page);
    const side = await grab();
    let dragging = -1;
    await touch(cdp, page, side, { x: -16, y: 0 }, 8, async () => {
      dragging = await page.locator(card).evaluateAll((els) => els.filter((e) => e.className.includes('opacity-30')).length);
    });
    expect(dragging, 'a sideways drag picks the stack card up').toBe(1);
  });

  test('dragging the stack panel handle moves the panel', async ({ page }) => {
    await openHarness(page, { players: 4, stack: true });
    const cdp = await page.context().newCDPSession(page);
    const handle = '[data-testid="shared-stack-handle"]';
    const before = await page.getByTestId('shared-stack').boundingBox();
    await touch(cdp, page, await center(page, handle), { x: -20, y: 6 }, 8);
    const after = await page.getByTestId('shared-stack').boundingBox();
    expect(after!.x).toBeLessThan(before!.x - 50);
  });
});

test.describe('touch on the battlefield with a toolbar showing', () => {
  test.use(touchDevice(890, 540));
  test.skip(({ browserName }) => browserName !== 'chromium', 'Real touch input goes through the Chrome DevTools protocol');

  test('swiping empty battlefield scrolls it', async ({ page }) => {
    await openHarness(page, { players: 4, stack: true });
    const found = await page.evaluate(() => {
      const bf = document.querySelector('[data-battlefield-owner="1"]') as HTMLElement;
      let scroller: HTMLElement | null = bf;
      while (scroller && !(/auto|scroll/.test(getComputedStyle(scroller).overflowY) && scroller.scrollHeight > scroller.clientHeight + 1)) {
        scroller = scroller.parentElement;
      }
      if (!scroller) {
        return null;
      }
      const box = bf.getBoundingClientRect();
      for (let y = box.bottom - 8; y > box.top + 8; y -= 8) {
        for (let x = box.right - 8; x > box.left + 8; x -= 8) {
          const el = document.elementFromPoint(x, y);
          if (el && bf.contains(el) && !el.closest('[data-card]')) {
            scroller.setAttribute('data-test-scroller', '');
            return { x, y };
          }
        }
      }
      return null;
    });
    expect(found, 'the player battlefield must overflow and leave empty space').not.toBeNull();
    const scroller = page.locator('[data-test-scroller]');
    const before = await scroller.evaluate((el) => el.scrollTop);
    const cdp = await page.context().newCDPSession(page);
    await touch(cdp, page, found!, { x: 0, y: -10 }, 8);
    expect(await scroller.evaluate((el) => el.scrollTop)).toBeGreaterThan(before);
  });
});

test.describe('mouse at desktop size', () => {
  test.use({ viewport: { width: 1280, height: 720 } });
  test.skip(({ browserName }) => browserName === 'firefox', 'Firefox drag emulation differs');

  test('dragging a hand card with the mouse starts a drag', async ({ page }) => {
    await openHarness(page, { players: 4, stack: true });
    const from = await center(page, HAND_CARD, 1);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    for (let i = 1; i <= 8; i++) {
      await page.mouse.move(from.x, from.y - i * 12);
    }
    const picked = await page.locator(HAND_CARD).evaluateAll((els) => els.filter((e) => getComputedStyle(e).opacity === '0').length);
    await page.mouse.up();
    expect(picked).toBe(1);
  });
});
