import { createContext, useContext } from 'react';
import type { PendingTargetPicker } from '../../hooks/usePendingTarget';

const PendingTargetContext = createContext<PendingTargetPicker | null>(null);
PendingTargetContext.displayName = 'PendingTargetContext';

export const PendingTargetProvider = PendingTargetContext.Provider;

export function usePendingTargetContext(): PendingTargetPicker {
  const ctx = useContext(PendingTargetContext);
  if (ctx == null) {
    throw new Error('PendingTargetContext is missing — render this subtree inside its provider');
  }
  return ctx;
}

/** Optional variant for components that may render outside PendingTargetProvider (e.g. isolated ZoneStack tests). */
export function useOptionalPendingTargetContext(): PendingTargetPicker | null {
  return useContext(PendingTargetContext);
}
