import { useSyncExternalStore } from 'react';

import { getAppIcon, subscribeAppIcon } from '@app/services';

export function useAppIcon(): string {
  return useSyncExternalStore(subscribeAppIcon, getAppIcon);
}
