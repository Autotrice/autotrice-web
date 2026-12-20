import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// One reader for the e2e stack's per-package .env.e2e. `npm run test:e2e`
// passes that file to docker compose, not to the Playwright process, so specs
// and global setup that need a value (server image, port) must read it here.
const ENV_FILE = resolve(__dirname, '..', '..', '..', '.env.e2e');

export function e2eEnv(name: string): string | undefined {
  if (process.env[name]) {
    return process.env[name];
  }
  try {
    const pin = readFileSync(ENV_FILE, 'utf-8');
    return new RegExp(`^${name}=(.*)$`, 'm').exec(pin)?.[1]?.trim() || undefined;
  } catch {
    return undefined;
  }
}
