import { defineConfig, devices } from '@playwright/test';

import { webkitLaunchOptions } from '../e2e/fixtures/webkit';

const PORT = Number(process.env.LAYOUT_PORT ?? 4174);
const VITE = 'node ../../node_modules/vite/bin/vite.js';
// The CI "Tablet layout" job tests a build, which loads much faster (see vite.config.ts). The default is the dev server:
// no build to wait for, and route-splitting.layout.spec.ts looks for the source files.
const BUILT = process.env.LAYOUT_BUILD === '1';

export default defineConfig({
  testDir: './specs',
  timeout: 180_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  workers: 4,
  retries: 0,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  outputDir: '../test-results/layout',
  use: {
    baseURL: `http://localhost:${PORT}`,
    colorScheme: 'dark',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    {
      name: 'webkit',
      // More are no faster on CI's four cores, and slow each test down until its clicks time out.
      workers: 2,
      use: { ...devices['Desktop Safari'], launchOptions: webkitLaunchOptions },
    },
  ],
  webServer: {
    command: BUILT
      ? `${VITE} build -c layout-tests/vite.config.ts && ${VITE} preview -c layout-tests/vite.config.ts --port ${PORT} --strictPort`
      : `${VITE} --port ${PORT} --strictPort --open false`,
    cwd: '..',
    url: `http://localhost:${PORT}/layout-tests/harness.html`,
    // The snow of December and January keeps a browser without a GPU busy: CI spent most of the tests' time on it.
    env: { BROWSER: 'none', VITE_DISABLE_SEASONAL_EFFECTS: 'true' },
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
