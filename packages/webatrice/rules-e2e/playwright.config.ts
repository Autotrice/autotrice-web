// Rules-automation browser tests (`npm run test:rules-e2e`).
//
// Unlike the main e2e suite (docker + upstream servatrice image), this one
// starts a local servatrice.exe built from the server's develop branch
// (see README.md) with the Forge card scripts in fixtures/cardsfolder, so the
// "Automate card effects" game mode can be driven through the real UI.
// Ports are random per run (see ports.ts). The existing e2e suite is untouched;
// its page objects, deck helpers and network stubbing are imported from ../e2e.

import { defineConfig, devices } from '@playwright/test';

import { APP_PORT } from './ports';

export default defineConfig({
  testDir: './specs',
  timeout: 90_000,
  expect: { timeout: 10_000 },
  fullyParallel: false, // one servatrice shared by all specs
  retries: 0,
  workers: 1,
  reporter: 'list',
  globalSetup: './global-setup.ts',
  use: {
    baseURL: `http://localhost:${APP_PORT}`,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    // Serves the production build in build/ (run `npm run build` first; the
    // test:rules-e2e script does).
    command: `npm run preview -- --port ${APP_PORT} --strictPort`,
    cwd: '..',
    url: `http://localhost:${APP_PORT}`,
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
