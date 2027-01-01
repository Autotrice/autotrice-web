import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Crown, Plus } from 'lucide-react';

import { FoilBadge } from '@app/components';

import { fetchOracleText } from '../../bracketSources';
import { canTakeSecondCommander, commanderPairStatus } from '../../commanderPairing';
import { useQuickAddSuggestions } from '../../hooks/useQuickAddSuggestions';
import type { DeckCard } from '../../types';

export const MAX_COMMANDER_SLOTS = 2;

export interface CommanderSlotsProps {
  cards: readonly DeckCard[];
  /** Marks `name` as a commander (adding it to the main deck when absent); `replaceIndex` is unmarked in the same edit. */
  onAssign: (name: string, replaceIndex?: number) => void;
  onUnmark: (index: number) => void;
  onShowDetails?: (card: DeckCard) => void;
}

interface Target {
  /** Row being swapped out, or undefined when filling an empty slot. */
  replaceIndex?: number;
  opener: HTMLElement | null;
}

function isLegendary(card: DeckCard): boolean {
  return /legendary/i.test(card.typeLine ?? '');
}

function CommanderPicker({ cards, target, onPick, onClose }: {
  cards: readonly DeckCard[];
  target: Target;
  onPick: (name: string) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const inputId = useId();
  const [query, setQuery] = useState('');
  const { suggestions } = useQuickAddSuggestions(query);
  const candidates = useMemo(
    () => cards.filter((c) => c.category === 'main' && !c.isCommander && isLegendary(c)).slice(0, 8),
    [cards],
  );
  return (
    <div role="dialog" aria-label={t('CommanderSlots.picker.title')} className="mt-2 rounded-ui-sm border border-border p-3">
      <label htmlFor={inputId} className="text-xs text-text-muted">{t('CommanderSlots.picker.search')}</label>
      <input
        id={inputId}
        autoFocus
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            onClose();
          } else if (e.key === 'Enter' && suggestions[0]) {
            onPick(suggestions[0].name);
          }
        }}
        className="mt-1 w-full rounded-ui-sm border border-border bg-bg-elevated px-2 py-1 text-sm"
      />
      {suggestions.length > 0 && (
        <ul aria-label={t('CommanderSlots.picker.results')} className="mt-2">
          {suggestions.map((s) => (
            <li key={s.name}>
              <button
                type="button"
                className="w-full px-2 py-1 text-left text-sm hover:bg-bg-elevated"
                onClick={() => onPick(s.name)}
              >
                {s.name}
              </button>
            </li>
          ))}
        </ul>
      )}
      {candidates.length > 0 && (
        <>
          <p className="mt-2 text-xs text-text-muted">{t('CommanderSlots.picker.fromDeck')}</p>
          <ul aria-label={t('CommanderSlots.picker.deckCandidates')}>
            {candidates.map((c) => (
              <li key={c.name}>
                <button
                  type="button"
                  className="w-full px-2 py-1 text-left text-sm hover:bg-bg-elevated"
                  onClick={() => onPick(c.name)}
                >
                  {c.name}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      <button type="button" className="mt-2 text-xs text-text-muted underline" onClick={onClose}>
        {t(target.replaceIndex === undefined ? 'CommanderSlots.picker.cancel' : 'CommanderSlots.picker.keepCurrent')}
      </button>
    </div>
  );
}

export function CommanderSlots({ cards, onAssign, onUnmark, onShowDetails }: CommanderSlotsProps) {
  const { t } = useTranslation();
  const [target, setTarget] = useState<Target | null>(null);
  const sectionRef = useRef<HTMLElement>(null);
  const commanders = cards
    .map((card, index) => ({ card, index }))
    .filter(({ card }) => card.isCommander === true)
    .slice(0, MAX_COMMANDER_SLOTS);
  const commanderNames = commanders.map(({ card }) => card.name).join('\n');
  const [oracle, setOracle] = useState<ReadonlyMap<string, string>>(new Map());
  useEffect(() => {
    if (!commanderNames) {
      return;
    }
    let cancelled = false;
    void fetchOracleText(commanderNames.split('\n')).then((result) => {
      if (!cancelled && result.status !== 'unavailable') {
        setOracle(result.data);
      }
    }).catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [commanderNames]);
  const asPairing = (card: DeckCard) => ({ name: card.name, text: oracle.get(card.name.toLowerCase()), typeLine: card.typeLine });
  const first = commanders[0] ? asPairing(commanders[0].card) : undefined;
  const second = commanders[1] ? asPairing(commanders[1].card) : undefined;
  const pairIllegal = first && second && commanderPairStatus(first, second) === 'illegal';
  const emptyLabel = commanders.length === 0
    ? 'CommanderSlots.choose'
    : first && canTakeSecondCommander(first) ? 'CommanderSlots.addPartner' : 'CommanderSlots.addSecond';
  const closePicker = () => {
    const opener = target?.opener;
    setTarget(null);
    // The opener can be gone after a pick re-renders the slots; fall back to the slot bar.
    (opener?.isConnected ? opener : sectionRef.current)?.focus();
  };
  return (
    <section ref={sectionRef} tabIndex={-1} aria-label={t('CommanderSlots.title')} className="mb-4 rounded-ui border border-border p-3">
      <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold">
        <Crown aria-hidden className="size-4" />
        {t('CommanderSlots.title')}
      </h2>
      {pairIllegal && (
        <p role="alert" className="mb-2 text-sm text-warning">{t('CommanderSlots.illegalPair')}</p>
      )}
      <ul className="flex flex-wrap gap-2">
        {commanders.map(({ card, index }) => (
          <li key={`${card.name}-${index}`} className="flex items-center gap-2 rounded-ui-sm border border-border px-2 py-1 text-sm">
            <span>{card.name}</span>
            {card.foil && <FoilBadge finish={card.foil} />}
            {card.colorIdentity && card.colorIdentity.length > 0 && (
              <span
                role="img"
                aria-label={t('CommanderSlots.colorIdentity', { colors: card.colorIdentity.join('') })}
                className="text-xs text-text-muted"
              >
                {card.colorIdentity.join('')}
              </span>
            )}
            {onShowDetails && (
              <button
                type="button"
                className="text-xs underline"
                aria-label={t('CommanderSlots.detailsNamed', { name: card.name })}
                onClick={() => onShowDetails(card)}
              >
                {t('CommanderSlots.details')}
              </button>
            )}
            <button
              type="button"
              className="text-xs underline"
              aria-label={t('CommanderSlots.swapNamed', { name: card.name })}
              onClick={(e) => setTarget({ replaceIndex: index, opener: e.currentTarget })}
            >
              {t('CommanderSlots.swap')}
            </button>
            <button
              type="button"
              className="text-xs underline"
              aria-label={t('CommanderSlots.unmarkNamed', { name: card.name })}
              onClick={() => onUnmark(index)}
            >
              {t('CommanderSlots.unmark')}
            </button>
          </li>
        ))}
        {commanders.length < MAX_COMMANDER_SLOTS && (
          <li>
            <button
              type="button"
              className="flex items-center gap-1 rounded-ui-sm border border-dashed border-border px-2 py-1 text-sm"
              onClick={(e) => setTarget({ opener: e.currentTarget })}
            >
              <Plus aria-hidden className="size-4" />
              {t(emptyLabel)}
            </button>
          </li>
        )}
      </ul>
      {target && (
        <CommanderPicker
          cards={cards}
          target={target}
          onClose={closePicker}
          onPick={(name) => {
            onAssign(name, target.replaceIndex);
            closePicker();
          }}
        />
      )}
    </section>
  );
}
