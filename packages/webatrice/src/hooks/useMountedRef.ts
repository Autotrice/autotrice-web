import { useEffect, useRef, type RefObject } from 'react';

/** Tracks whether the owning component is currently mounted, resetting on StrictMode remounts. */
export function useMountedRef(): RefObject<boolean> {
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  return mountedRef;
}
