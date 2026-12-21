// Unit test suite. Each spec (colocated as src/**/*.spec.ts) exercises a
// single module in isolation — command builders, event handlers, protobuf
// framing, utilities — in jsdom with no network and no WebSocket. Fast and
// deterministic; the coverage gate below only ratchets up.

import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./src/setupTests.ts'],
    include: ['src/**/*.spec.ts'],
    exclude: ['node_modules', 'dist', 'coverage', 'integration'],
    isolate: true,
    pool: 'threads',
    maxWorkers: 4,
    testTimeout: 10000,
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html', 'json-summary'],
      reportsDirectory: './coverage/testing',
      include: ['src/**/*.ts'],
      exclude: [
        'src/**/*.spec.ts',
        'src/**/__mocks__/**',
        'src/__test-utils__/**',
        'src/testing/**',
        'src/setupTests.ts',
      ],
      thresholds: {
        statements: 95,
        functions: 95,
        lines: 95,
        // Floor at 89.4 (suite at 89.73% on 2026-12-20) keeps about three
        // branches of slack, so unrelated PRs don't trip CI on a small dip;
        // the target is 95. The remaining branches sit mostly in
        // commands/services, not events.
        branches: 89.4,
      },
    },
  },
});
