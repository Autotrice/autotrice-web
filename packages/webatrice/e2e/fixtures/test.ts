import { test as base, type BrowserContext, type BrowserContextOptions, type Page } from '@playwright/test';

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
// Its backdrop takes the clicks a spec aims at the page, so whenever it shows, it is closed first.
function dismissStartupTips(page: Page): void {
  void page.addLocatorHandler(
    page.getByRole('dialog').filter({ hasText: 'Welcome to Webatrice' }),
    async (dialog) => {
      await dialog.getByRole('button', { name: 'Got it', exact: true }).click();
    },
  );
}

function dismissStartupTipsIn(context: BrowserContext): void {
  context.pages().forEach(dismissStartupTips);
  context.on('page', dismissStartupTips);
}

interface E2EFixtures {
  newContext: (options?: BrowserContextOptions) => Promise<BrowserContext>;
}

export const test = base.extend<E2EFixtures>({
  context: async ({ context }, use) => {
    const isolation = await isolateNetwork(context);
    dismissStartupTipsIn(context);
    await use(context);
    isolation.assertNoUnexpectedRequests();
  },

  newContext: async ({ browser }, use) => {
    const opened: { context: BrowserContext; isolation: NetworkIsolation }[] = [];

    await use(async (options) => {
      const context = await browser.newContext(options);
      dismissStartupTipsIn(context);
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
