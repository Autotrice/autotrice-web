import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// The Servatrice version the e2e suite is running against.
//
// global-setup publishes the version the server advertises
// (SERVATRICE_ADVERTISED_VERSION) by decoding Event_ServerIdentification, so
// specs should prefer it: it is independent of the image tag. The image name
// is only a fallback for runs that skip global setup (a server that is already
// up), and the pin in .env.e2e is the last resort because `npm run test:e2e`
// passes that file to docker compose, not to the Playwright process.
const ENV_FILE = resolve(__dirname, '..', '..', '..', '..', '.env.e2e');

export function servatriceImage(): string {
  if (process.env.SERVATRICE_IMAGE) {
    return process.env.SERVATRICE_IMAGE;
  }
  try {
    const pin = readFileSync(ENV_FILE, 'utf-8');
    return /^SERVATRICE_IMAGE=(.*)$/m.exec(pin)?.[1] ?? '';
  } catch {
    return '';
  }
}

export function servatriceVersion(): string {
  return process.env.SERVATRICE_ADVERTISED_VERSION || servatriceImage();
}

export function isServatrice31(): boolean {
  return /master|3\.1/.test(servatriceVersion());
}

export function serverHasReports(): boolean {
  return !/Release-3\.0\./.test(servatriceVersion());
}
