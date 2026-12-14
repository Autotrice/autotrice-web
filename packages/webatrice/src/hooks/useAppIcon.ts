import { useSyncExternalStore } from 'react';

import { getAppIconSnapshot, subscribeAppIcon, type AppIconSnapshot } from '@app/services';

export function useAppIcon(): AppIconSnapshot {
  return useSyncExternalStore(subscribeAppIcon, getAppIconSnapshot);
}
