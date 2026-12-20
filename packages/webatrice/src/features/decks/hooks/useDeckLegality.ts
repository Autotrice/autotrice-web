import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';

import { cardLookupRevision, getFormatRules, lookupCardsCached, subscribeCardLookups } from '@app/services';

import { deckLegality, legalityFacts, toFormatRules, type DeckLegality, type FormatRules, type LegalityFacts } from '../deckLegality';
import { PRERELEASE_FORMAT } from '../prerelease/sealedCod';
import { sealedLegality } from '../prerelease/sealedValidation';
import type { HydratedDeck } from '../types';

export interface UseDeckLegality extends DeckLegality {
  loading: boolean;
  /** Prerelease decks: cards in the main deck, for the sealed summary (CR 100.2b minimum). */
  sealedMainCount?: number;
  /** Sealed Commander: the deck size checked and the commander count, for the sealed summary. */
  sealedTarget?: number;
  sealedAtLeast?: boolean;
  sealedCommanderCount?: number;
}

const EMPTY_FACTS: ReadonlyMap<string, LegalityFacts | undefined> = new Map();

export function useDeckLegality(deck: HydratedDeck | null): UseDeckLegality {
  const lookupRevision = useSyncExternalStore(subscribeCardLookups, cardLookupRevision);
  const format = deck?.format ?? '';
  const namesKey = useMemo(
    () => Array.from(new Set((deck?.cards ?? []).map((c) => c.name))).sort().join('\n'),
    [deck?.cards],
  );

  const [facts, setFacts] = useState<{ key: string; byName: ReadonlyMap<string, LegalityFacts | undefined> }>();
  const [rules, setRules] = useState<{ format: string; rules: FormatRules | undefined }>();

  useEffect(() => {
    if (!namesKey) {
      setFacts({ key: namesKey, byName: EMPTY_FACTS });
      return;
    }
    const controller = new AbortController();
    lookupCardsCached(namesKey.split('\n'), controller.signal, true)
      .then((lookups) => {
        if (!controller.signal.aborted) {
          const byName = new Map<string, LegalityFacts | undefined>();
          for (const [name, lookup] of lookups) {
            byName.set(name, legalityFacts(lookup));
          }
          setFacts({ key: namesKey, byName });
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setFacts({ key: namesKey, byName: EMPTY_FACTS });
        }
      });
    return () => {
      controller.abort();
    };
  }, [namesKey, lookupRevision]);

  useEffect(() => {
    let cancelled = false;
    getFormatRules(format)
      .then((found) => {
        if (!cancelled) {
          setRules({ format, rules: toFormatRules(found) });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setRules({ format, rules: undefined });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [format]);

  const sealed = format === PRERELEASE_FORMAT;
  const loading = !sealed && (facts?.key !== namesKey || rules?.format !== format);
  const prerelease = deck?.meta.prerelease;
  const result = useMemo(
    () => {
      if (sealed) {
        const { mainCount, targetMain, atLeast, commanderCount, ...rest } = sealedLegality(deck?.cards ?? [], prerelease);
        return {
          ...rest,
          sealedMainCount: mainCount,
          sealedTarget: targetMain,
          sealedAtLeast: atLeast,
          ...(prerelease?.commander ? { sealedCommanderCount: commanderCount } : {}),
        };
      }
      return deckLegality(deck?.cards ?? [], loading ? '' : format, facts?.byName ?? EMPTY_FACTS, rules?.rules);
    },
    [deck?.cards, format, facts, rules, loading, sealed, prerelease],
  );
  return { ...result, loading };
}
