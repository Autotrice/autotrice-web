import { useEffect, useMemo, useState } from 'react';

import { lookupCard } from '@app/services';

import type { StackSummaryItem } from '../../TurnBar/stackSummary';
import { seatCardMetaFromLookup, type SeatCardMeta } from '../PlayerBoard/useSeatCardMetadata';

/** Card data of every spell on the stack, by name. */
export function useStackCardMeta(items: readonly StackSummaryItem[]) {
  const [metaByName, setMetaByName] = useState<Map<string, SeatCardMeta>>(() => new Map());

  // Load card metadata for spells currently on the stack so Resolve knows whether a card is an
  // instant/sorcery (server Forge resolution) vs. a permanent (enters the battlefield with P/T).
  const missingNames = useMemo(() => {
    const names = new Set<string>();
    for (const item of items) {
      if (item.card.name && !metaByName.has(item.card.name)) {
        names.add(item.card.name);
      }
    }
    return Array.from(names);
  }, [items, metaByName]);

  useEffect(() => {
    if (missingNames.length === 0) {
      return;
    }
    let cancelled = false;
    void Promise.all(missingNames.map(async (name) => [name, seatCardMetaFromLookup(await lookupCard(name))] as const))
      .then((entries) => {
        if (cancelled) {
          return;
        }
        setMetaByName((prev) => {
          const next = new Map(prev);
          for (const [name, meta] of entries) {
            next.set(name, meta);
          }
          return next;
        });
      });
    return () => {
      cancelled = true;
    };
  }, [missingNames]);

  return metaByName;
}
