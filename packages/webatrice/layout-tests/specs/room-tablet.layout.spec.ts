import { expect, test, type Page } from '@playwright/test';
import { openHarness } from '../fixtures/harness';

const paneRects = (page: Page) => page.locator('.room-view__grid').evaluate((grid) => Array.from(grid.children, (pane) => {
  const { left, top, width, height } = pane.getBoundingClientRect();
  return { left, top, width, height };
}));

test('iPad portrait: games take the full width, chat and people share the row below', async ({ page }) => {
  await page.setViewportSize({ width: 820, height: 1180 });
  await openHarness(page, { route: 'room' });
  await expect(page.getByRole('log')).toBeVisible();
  const [games, people, chat] = await paneRects(page);
  expect(people.top).toBeGreaterThan(games.top + games.height - 1);
  expect(chat.top).toBe(people.top);
  expect(chat.left).toBeLessThan(people.left);
  expect(games.width).toBeGreaterThan(chat.width + people.width);
});

test('iPad landscape keeps the people column beside the games', async ({ page }) => {
  await page.setViewportSize({ width: 1180, height: 820 });
  await openHarness(page, { route: 'room' });
  await expect(page.getByRole('log')).toBeVisible();
  const [games, people] = await paneRects(page);
  expect(people.top).toBe(games.top);
  expect(people.left).toBeGreaterThan(games.left + games.width - 1);
});
