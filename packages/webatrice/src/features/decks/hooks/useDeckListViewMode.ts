import { useEffect, useState } from 'react';
import { readLocalStorage, writeLocalStorage } from '@app/services';

export type DeckListViewMode = 'card' | 'compact';

export const VIEW_MODE_STORAGE_KEY = 'decks:viewMode';

export function readStoredViewMode(): DeckListViewMode {
  const raw = readLocalStorage(VIEW_MODE_STORAGE_KEY);
  if (raw === 'compact' || raw === 'card') {
    return raw;
  }
  return 'card';
}

export function useDeckListViewMode(): [DeckListViewMode, (mode: DeckListViewMode) => void] {
  const [viewMode, setViewMode] = useState<DeckListViewMode>(readStoredViewMode);
  useEffect(() => {
    writeLocalStorage(VIEW_MODE_STORAGE_KEY, viewMode);
  }, [viewMode]);
  return [viewMode, setViewMode];
}
