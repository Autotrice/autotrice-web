import type { Locator, Page } from '@playwright/test';

/** An open tab in the rail: a link in one of the drawers under the places, or among the other open pages. */
export function sidebarTab(page: Page, name?: string | RegExp): Locator {
  const rail = page.getByRole('navigation', { name: /^main navigation$/i });
  return rail.getByRole('link', name != null ? { name } : {}).and(rail.locator('[data-rail-tab]'));
}

export function navRailLink(page: Page, name: string | RegExp): Locator {
  return page.getByRole('navigation', { name: /^main navigation$/i }).getByRole('link', { name });
}

export function homeLink(page: Page): Locator {
  return page.getByRole('link', { name: /^webatrice home$/i });
}
