import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { usePushToast } from '@app/components';

/**
 * Tells the player how many tokens were held back because the shared createToken budget ran out, so a capped
 * create-all, a held "Create another token" shortcut or a racing submit never drops tokens silently (#645).
 */
export function useTokenShortfallNotice(): (notCreated: number) => void {
  const { t } = useTranslation();
  const pushToast = usePushToast();
  return useCallback((notCreated: number) => {
    if (notCreated > 0) {
      pushToast(t('GamePrompt.token.notCreated', { count: notCreated }), { severity: 'warning', sessionScoped: true });
    }
  }, [pushToast, t]);
}
