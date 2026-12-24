import { expect, test } from '@playwright/test';

import { openHarness, settle } from '../fixtures/harness';

const VIEWPORTS = [
  { width: 1280, height: 720 },
  { width: 1920, height: 1080 },
];

interface Box { left: number; top: number; right: number; bottom: number }
const overlaps = (a: Box, b: Box) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;

for (const rail of [1, 2] as const) {
  for (const viewport of VIEWPORTS) {
    test(`rail=${rail} at ${viewport.width}x${viewport.height}: rail clears hand and stack, action item lowest`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await openHarness(page, { players: 4, rail, stack: true });
      await settle(page);
      const result = await page.evaluate(() => {
        const box = (el: Element): Box => {
          const r = el.getBoundingClientRect();
          return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
        };
        const rails = document.querySelector('[data-testid="action-rail"]');
        const visible = rails != null && getComputedStyle(rails).display !== 'none';
        const others = [
          ...document.querySelectorAll('[data-testid="shared-stack"], .game__tray'),
        ].map((el) => ({ name: (el as HTMLElement).dataset.testid ?? el.className, box: box(el) }));
        const board = document.querySelector('[data-game-board]');
        const primary = document.querySelector('[data-testid="action-rail-primary"]');
        const primaryBottom = primary ? primary.getBoundingClientRect().bottom : 0;
        // Passive chips sit beside the action item or on a line above it, never below it.
        const chipsBelow = [...document.querySelectorAll('[data-testid="action-rail-secondary"] > *')]
          .filter((el) => el.getBoundingClientRect().bottom > primaryBottom + 1).length;
        return {
          chipsBelow: primary ? chipsBelow : 0,
          visible,
          rail: rails ? box(rails) : null,
          board: board ? box(board) : null,
          height: rails ? rails.getBoundingClientRect().height : 0,
          others,
        };
      });
      expect(result.visible, 'rail shown').toBe(true);
      const railBox = result.rail!;
      const failures = result.others.filter((o) => overlaps(railBox, o.box)).map((o) => o.name);
      expect(failures).toEqual([]);
      expect(result.chipsBelow, 'chips below the action item').toBe(0);
      expect(railBox.left).toBeGreaterThanOrEqual(result.board!.left - 1);
      expect(railBox.right).toBeLessThanOrEqual(result.board!.right + 1);
      expect(result.height).toBeLessThan(viewport.height * 0.25);
    });
  }
}
