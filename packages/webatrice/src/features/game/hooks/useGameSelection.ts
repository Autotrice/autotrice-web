import { Dispatch, SetStateAction, useCallback, useEffect, useState } from 'react';

import { EMPTY_SELECTION } from '../utils/selection';
import { ESCAPE_SELECTION, registerEscape } from './escapeStack';

export interface GameSelection {
  selectedCardKeys: ReadonlySet<string>;
  setSelectedCardKeys: Dispatch<SetStateAction<ReadonlySet<string>>>;
  clearSelection: () => void;
}

export function useGameSelection(): GameSelection {
  const [selectedCardKeys, setSelectedCardKeys] = useState<ReadonlySet<string>>(EMPTY_SELECTION);

  const clearSelection = useCallback(() => {
    setSelectedCardKeys(EMPTY_SELECTION);
  }, []);

  // Always registered, but it only consumes Escape when something is selected.
  const hasSelection = selectedCardKeys.size > 0;
  useEffect(() => registerEscape(ESCAPE_SELECTION, () => {
    if (!hasSelection) {
      return false;
    }
    clearSelection();
    return true;
  }), [hasSelection, clearSelection]);

  return { selectedCardKeys, setSelectedCardKeys, clearSelection };
}
