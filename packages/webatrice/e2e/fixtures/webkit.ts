import type { LaunchOptions } from '@playwright/test';

/**
 * WebKit on Linux paints with OpenGL. Without a GPU, as in CI, Mesa then does that on the processor, and one game board
 * kept all four cores busy. WebKit's own processor painting takes less than half the time.
 */
export const webkitLaunchOptions: LaunchOptions = {
  env: { ...process.env, WEBKIT_SKIA_ENABLE_CPU_RENDERING: '1' },
};
