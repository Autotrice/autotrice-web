import { e2eEnv } from '../env';

// The Servatrice version the e2e suite is running against.
//
// global-setup publishes the version the server advertises
// (SERVATRICE_ADVERTISED_VERSION) by decoding Event_ServerIdentification, so
// specs should prefer it: it is independent of the image tag. The image name
// is only a fallback for runs that skip global setup (a server that is already
// up), and the pin in .env.e2e is the last resort.
export function servatriceImage(): string {
  return e2eEnv('SERVATRICE_IMAGE') ?? '';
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
