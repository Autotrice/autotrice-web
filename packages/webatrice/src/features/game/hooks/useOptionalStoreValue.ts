import { useContext, useSyncExternalStore } from 'react';
import { ReactReduxContext } from 'react-redux';
import type { RootState } from '@app/store';

const subscribeToNothing = () => () => {};

/**
 * `useAppSelector` for hooks that presentational board parts use: those also render without a store, where the value is
 * undefined. `select` must return a primitive or a stored reference.
 */
export function useOptionalStoreValue<T>(select: (state: RootState) => T): T | undefined {
  const store = useContext(ReactReduxContext)?.store;
  return useSyncExternalStore(
    store ? store.subscribe : subscribeToNothing,
    () => (store ? select(store.getState() as RootState) : undefined),
  );
}
