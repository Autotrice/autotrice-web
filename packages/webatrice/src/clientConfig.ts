import { SOCKATRICE_FEATURES } from '@autotrice/sockatrice';

import type { WebsocketTypes } from '@autotrice/sockatrice/types';

export { CLIENT_OPTIONS } from './clientOptions';

// Servers running commander rules refuse join/create from clients that do not advertise this.
export const COMMANDER_RULES_FEATURE = 'commander_rules_v1';

const APP_FEATURES = [
  '2.7.0_min_version',
  '2.8.0_min_version',
  COMMANDER_RULES_FEATURE,
] as const;

export function formatClientVersion(version: string, buildDate: string): string {
  return `webatrice-${version} (${buildDate})`;
}

export const CLIENT_VERSION = formatClientVersion(__WEBATRICE_VERSION__, __WEBATRICE_BUILD_DATE__);

export const CLIENT_CONFIG: WebsocketTypes.ClientConfig = {
  clientid: 'webatrice',
  clientver: CLIENT_VERSION,
  clientfeatures: [...SOCKATRICE_FEATURES, ...APP_FEATURES],
};
