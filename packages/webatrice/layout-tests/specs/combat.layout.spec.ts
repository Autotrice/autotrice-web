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

const DESKTOP_VIEWPORTS = [
  { width: 1280, height: 720 },
  { width: 1440, height: 900 },
];

for (const viewport of DESKTOP_VIEWPORTS) {
  for (const combat of ['attack', 'block'] as const) {
    test(`combat=${combat} at ${viewport.width}x${viewport.height}: collapse clears hand, stack, and lands`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await openHarness(page, { players: 4, combat, stack: true });
      await settle(page);

      const panelTestId = combat === 'attack' ? 'attack-summary' : 'block-panel';
      const bar = page.getByTestId('combat-bar');
      const toggle = page.getByTestId('combat-collapse-toggle');
      await expect(bar).toBeVisible();
      await expect(toggle).toBeVisible();
      await toggle.click({ trial: true });

      const expandedBox = (await bar.boundingBox())!;
      await toggle.click();
      await expect(bar).toHaveAttribute('data-collapsed', 'true');
      await expect(page.getByTestId('combat-bar-detail')).toBeHidden();
      await expect(page.getByTestId('combat-collapsed-summary')).toBeVisible();

      const collapsedBox = (await bar.boundingBox())!;
      expect(collapsedBox.height).toBeLessThanOrEqual(44);
      expect(collapsedBox.height).toBeLessThan(expandedBox.height);
      expect(collapsedBox.width).toBeLessThan(expandedBox.width);

      const check = await page.evaluate(() => {
        const box = (el: Element): Box => {
          const r = el.getBoundingClientRect();
          return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
        };
        const barEl = document.querySelector('[data-testid="combat-bar"]')!;
        const railEl = document.querySelector('[data-testid="action-rail"]')!;
        const barBox = box(barEl);
        const covered = [...document.querySelectorAll('[data-testid="shared-stack"], .game__tray')]
          .map((el) => ({ name: (el as HTMLElement).dataset.testid ?? el.className, box: box(el) }))
          .filter((o) => barBox.left < o.box.right - 1 && o.box.left < barBox.right - 1
            && barBox.top < o.box.bottom - 1 && o.box.top < barBox.bottom - 1)
          .map((o) => o.name);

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
        return { covered, bottomRowCount: bottomRow.length, blockedByRail };
      });

      expect(check.covered, 'collapsed bar clears stack and hand tray').toEqual([]);
      expect(check.bottomRowCount, 'found Alex bottom-row lands').toBeGreaterThanOrEqual(6);
      expect(check.blockedByRail, 'bottom-row lands stay clickable when collapsed').toEqual([]);

      await page.getByTestId('combat-collapse-toggle').click();
      await expect(bar).not.toHaveAttribute('data-collapsed');
      await expect(page.getByTestId(panelTestId)).toBeVisible();
    });
  }
}
