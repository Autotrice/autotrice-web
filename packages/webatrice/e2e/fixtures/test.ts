import { test as base, type BrowserContext, type BrowserContextOptions } from '@playwright/test';

import { isolateNetwork, type NetworkIsolation } from './network';

export { expect } from '@playwright/test';

// The `test` every e2e spec imports instead of `@playwright/test`'s.
//
// - `context` (and so `page`) is network-isolated; see `./network.ts`.
// - `newContext()` replaces `browser.newContext()` for multi-client specs: it
//   applies the same isolation (a raw `browser.newContext()` would bypass it)
//   and closes every context it made when the test ends, pass or fail. Specs
//   should not close them in a `finally`: closing before the failure is
//   recorded loses the page snapshot Playwright attaches to a failed test.

// The startup tips dialog (#490) opens over the app once per launch, and every fresh e2e browser is a new launch.
// Its backdrop takes the clicks a spec aims at the page and its focus trap takes the Tab presses of keyboard-only
// specs, so an init script closes it the moment it appears. (A Playwright locator handler would not do: it runs
// only before locator actions, not before page.keyboard presses, and the dialog can open after the page looks ready.)
function closeStartupTipsOnSight(): void {
  const close = () => {
    for (const dialog of document.querySelectorAll('[role="dialog"]')) {
      if (dialog.textContent?.includes('Welcome to Webatrice')) {
        [...dialog.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Got it')?.click();
      }
    }
  };
  new MutationObserver(close).observe(document, { childList: true, subtree: true });
}

async function dismissStartupTipsIn(context: BrowserContext): Promise<void> {
  await context.addInitScript(closeStartupTipsOnSight);
}

interface E2EFixtures {
  newContext: (options?: BrowserContextOptions) => Promise<BrowserContext>;
}

export const test = base.extend<E2EFixtures>({
  context: async ({ context }, use) => {
    const isolation = await isolateNetwork(context);
    await dismissStartupTipsIn(context);
    await use(context);
    isolation.assertNoUnexpectedRequests();
  },

  newContext: async ({ browser }, use) => {
    const opened: { context: BrowserContext; isolation: NetworkIsolation }[] = [];

    await use(async (options) => {
      const context = await browser.newContext(options);
      await dismissStartupTipsIn(context);
      opened.push({ context, isolation: await isolateNetwork(context) });
      return context;
    });

    for (const { context } of opened) {
      await context.close();
    }
    for (const { isolation } of opened) {
      isolation.assertNoUnexpectedRequests();
    }
  },
});
