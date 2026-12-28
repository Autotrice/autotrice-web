import { useSyncExternalStore } from 'react';

import { getNameImagesVersion, subscribeNameImages } from '@app/services';

/**
 * The version of the name → picture index. A component that draws a card picture by name calls this so it renders
 * again when a name resolves (and any memo holding such a URL lists it in its deps).
 */
export function useNameImages(): number {
  return useSyncExternalStore(subscribeNameImages, getNameImagesVersion, getNameImagesVersion);
}
