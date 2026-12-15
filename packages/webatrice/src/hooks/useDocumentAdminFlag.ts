import { useEffect } from 'react';

import { useUserCapabilities } from './useUserCapabilities';

/** The `<html>` attribute set while a server admin is signed in. */
export const ADMIN_FLAG_ATTRIBUTE = 'data-webatrice-admin';

/**
 * Marks `<html>` while the signed-in user is a server admin, and clears it otherwise (signed out, or a plain user).
 * Scripts outside the React app read it: the stack's sync widget shows its sync pill and popup only to admins
 * (DanFLewis/webatrice#357). It only hides UI; the sync itself still needs the sync password.
 */
export function useDocumentAdminFlag(): void {
  const { isAdmin } = useUserCapabilities();

  useEffect(() => {
    const root = document.documentElement;
    if (isAdmin) {
      root.setAttribute(ADMIN_FLAG_ATTRIBUTE, '1');
    } else {
      root.removeAttribute(ADMIN_FLAG_ATTRIBUTE);
    }
    return () => root.removeAttribute(ADMIN_FLAG_ATTRIBUTE);
  }, [isAdmin]);
}
