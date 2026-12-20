import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';

import type { DumpZoneOnError } from '@autotrice/sockatrice';

import { useGameCommandFailure } from './useGameCommandFailure';

/**
 * The onError callback for a library dump ("View library", a top-N view, or a refresh after a stale
 * pick): one error toast saying the view could not be opened, so a refused dump does not leave the
 * dialog silently empty. Silent in read-only replay, where nothing can be refused.
 */
export function useLibraryViewFailure(): DumpZoneOnError {
  const { t } = useTranslation();
  const reportFailure = useGameCommandFailure();

  return useCallback<DumpZoneOnError>(
    (responseCode, _raw, failure) =>
      reportFailure(failure, responseCode, t('LibraryViewFailure.dumpFailed')),
    [reportFailure, t],
  );
}
