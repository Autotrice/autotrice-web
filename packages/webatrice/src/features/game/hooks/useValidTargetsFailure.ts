import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';

import { useGameCommandFailure } from './useGameCommandFailure';

export type ReportValidTargetsFailure = (responseCode?: number) => void;

/**
 * The failure callback for a valid-targets query: one error toast saying the legal targets could
 * not be checked, so a refused query does not look like "no legal targets". Silent in read-only
 * replay, where nothing can be refused.
 */
export function useValidTargetsFailure(): ReportValidTargetsFailure {
  const { t } = useTranslation();
  const reportFailure = useGameCommandFailure();

  return useCallback<ReportValidTargetsFailure>(
    (responseCode = 0) => reportFailure(undefined, responseCode, t('ValidTargetsFailure.queryFailed')),
    [reportFailure, t],
  );
}
