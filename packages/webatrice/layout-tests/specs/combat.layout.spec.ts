import { expect, test } from '@playwright/test';

import { openHarness, settle } from '../fixtures/harness';

const VIEWPORT = { width: 1280, height: 720 };

interface Box { left: number; top: number; right: number; bottom: number }
const overlaps = (a: Box, b: Box) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;

for (const combat of ['attack', 'block'] as const) {
  test(`combat=${combat} at 1280x720: the combat bar and its panel cover no hand or stack`, async ({ page }) => {
    await page.setViewportSize(VIEWPORT);
    await openHarness(page, { players: 4, combat });
    await settle(page);
    const panelTestId = combat === 'attack' ? 'attack-summary' : 'block-panel';
    await expect(page.getByTestId('combat-bar')).toBeVisible();
    await expect(page.getByTestId(panelTestId)).toBeVisible();

    const result = await page.evaluate(() => {
      const box = (el: Element): Box => {
        const r = el.getBoundingClientRect();
        return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
      };
      const bar = document.querySelector('[data-testid="combat-bar"]')!;
      const rail = document.querySelector('[data-testid="action-rail"]');
      const board = document.querySelector('[data-game-board]');
      const barBox = box(bar);
      const covered = [
        ...document.querySelectorAll('[data-testid="shared-stack"], .game__tray'),
      ].filter((el) => !bar.contains(el))
        .map((el) => {
          const data = (el as HTMLElement).dataset;
          const label = data.testid ?? data.cardName ?? data.zone ?? el.className.slice(0, 30);
          return { name: `${label} ${(el.textContent ?? '').slice(0, 20)}`, box: box(el) };
        });
      // Nothing may spill sideways out of the bar (it scrolls vertically when its panel is tall).
      const spill = [...bar.querySelectorAll('button, [data-testid]')]
        .map((el) => ({ name: (el as HTMLElement).dataset.testid ?? el.tagName, box: box(el) }))
        .filter((c) => c.box.right - c.box.left > 0
          && (c.box.left < barBox.left - 1 || c.box.right > barBox.right + 1))
        .map((c) => c.name);
      const buttons = [...bar.querySelectorAll('button')]
        .map((b) => ({ name: b.getAttribute('data-testid') ?? b.textContent ?? '', box: box(b) }));
      return {
        bar: barBox,
        rail: rail ? box(rail) : null,
        board: board ? box(board) : null,
        covered,
        spill,
        buttons,
        railScroll: rail ? rail.scrollHeight - rail.clientHeight : 0,
      };
    });

    expect(result.covered.filter((o) => overlaps(result.bar, o.box)).map((o) => o.name)).toEqual([]);
    expect(result.spill).toEqual([]);
    const clash: string[] = [];
    result.buttons.forEach((x, i) => result.buttons.slice(i + 1).forEach((y) => {
      if (overlaps(x.box, y.box)) {
        clash.push(`${x.name} / ${y.name}`);
      }
    }));
    expect(clash).toEqual([]);
    expect(result.bar.left).toBeGreaterThanOrEqual(result.board!.left - 1);
    expect(result.bar.right).toBeLessThanOrEqual(result.board!.right + 1);
    expect(result.bar.bottom).toBeLessThanOrEqual(VIEWPORT.height);
    expect(result.bar.bottom - result.bar.top).toBeLessThan(VIEWPORT.height * 0.4);
  });
}
