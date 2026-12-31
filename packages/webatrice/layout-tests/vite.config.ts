import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

import base from '../vite.config';

// The harness pages as a production build, for CI (see playwright.config.ts). The dev server sends every source file on
// its own, over a thousand requests for each page a test opens, and WebKit takes most of a test's time for those.
export default defineConfig({
  ...base,
  plugins: [react()], // without the service worker
  build: {
    ...base.build,
    outDir: 'build/layout-tests',
    rollupOptions: {
      ...base.build?.rollupOptions,
      input: ['index.html', 'layout-tests/harness.html', 'layout-tests/prompt-harness.html'],
    },
  },
});
