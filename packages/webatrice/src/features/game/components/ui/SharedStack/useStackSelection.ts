import { useState } from 'react';

/** The stack object the player picked; dropped as soon as the top of the stack changes. */
export function useStackSelection(topKey: string | null) {
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [seenTopKey, setSeenTopKey] = useState(topKey);
  if (seenTopKey !== topKey) {
    setSeenTopKey(topKey);
    setSelectedKey(null);
  }
  return [selectedKey, setSelectedKey] as const;
}
