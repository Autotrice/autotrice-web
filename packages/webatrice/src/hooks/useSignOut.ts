import { useCallback } from 'react';

import { useWebClient } from '@cockatrice/datatrice/react';

import { clearHomeSnapshot } from '../services/storage/homeSnapshot';
import { LoadingState } from './useSharedStore';
import { useSettings } from './useSettings';

/**
 * Signing out on purpose (the user menu, the Account page): forget the home snapshot, turn off "Sign in
 * automatically" so the next visit stays on the sign-in screen (DanFLewis/webatrice#396), then disconnect. A dropped
 * connection does not come through here, so automatic sign-in still reconnects after one.
 */
export function useSignOut(): () => void {
  const webClient = useWebClient();
  const settings = useSettings();
  return useCallback(() => {
    clearHomeSnapshot();
    if (settings.status === LoadingState.READY && settings.value?.autoConnect) {
      void settings.update({ autoConnect: false });
    }
    webClient.request.authentication.disconnect();
  }, [settings, webClient]);
}
