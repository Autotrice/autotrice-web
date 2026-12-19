import { useState } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cx } from '@app/utils';

import {
  activeCountersOf,
  counterSlotShortName,
  formatCardCounters,
  hasAnyCounter,
} from '../SeatCard/counterRules';
import { CounterGlyph } from '../SeatCard/CounterGlyph';
import { FloatingPromptItem, useFloatingPromptDragHandle } from '../FloatingPromptStack';
import { GAME_FOCUS_RING } from '../focusRing';
import { PickerCardChip } from './PickerCardChip';
import type { BattlefieldCardViewModel } from './playerBoard.types';
import type { CounterPrompt } from './useCounterManipulation';
import type { SeatCardMeta } from './useSeatCardMetadata';

export interface CounterManipulationBannerProps {
  prompt: CounterPrompt | null;
  ownCards: readonly BattlefieldCardViewModel[];
  cardMetaByName: ReadonlyMap<string, SeatCardMeta>;
  onPickScholarSearch: (sourceCardId: string, targetCardId: string, counterId: number) => void;
  onConfirmProliferate: (stackCardId: string, sourceName: string, selectedCardIds: readonly string[]) => void;
  onConfirmRipplesPhaseOut: (stackCardId: string, selectedCardIds: readonly string[]) => void;
  onDismiss: () => void;
}

const CHIP = cx(
  'rounded-ui-sm border border-border-subtle bg-bg-base px-2 py-1 text-[11px] font-semibold',
  'text-text-primary hover:border-accent hover:bg-bg-elevated',
  GAME_FOCUS_RING,
);

const PRIMARY_BTN = cx(
  'rounded-ui-sm bg-accent px-2.5 py-1 text-[11px] font-bold text-text-on-accent',
  'hover:bg-accent-hover',
  GAME_FOCUS_RING,
);

function CounterChipList({
  cards,
  cardMetaByName,
  onPick,
  emptyLabel,
}: {
  cards: readonly BattlefieldCardViewModel[];
  cardMetaByName: ReadonlyMap<string, SeatCardMeta>;
  onPick: (cardId: string, counterId: number) => void;
  emptyLabel: string;
}) {
  if (cards.length === 0) {
    return <span className="text-[11px] text-text-muted">{emptyLabel}</span>;
  }
  return (
    <div className="flex flex-wrap items-center gap-1">
      {cards.flatMap((c) =>
        activeCountersOf(c).map((cnt) => (
          <PickerCardChip
            key={`${c.id}-${cnt.id}`}
            card={c}
            cardMetaByName={cardMetaByName}
            label={`${c.name} (${counterSlotShortName(cnt.id, cnt.counterType)} ×${cnt.value})`}
            icon={cnt.counterType ? <CounterGlyph type={cnt.counterType} size={12} /> : undefined}
            onClick={() => onPick(c.id, cnt.id)}
          />
        )),
      )}
    </div>
  );
}

function BannerBody(props: Omit<CounterManipulationBannerProps, 'prompt'> & { prompt: CounterPrompt }) {
  const { t } = useTranslation();
  const { prompt, ownCards, cardMetaByName } = props;

  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const toggleId = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  switch (prompt.kind) {
    case 'scholar_search': {
      const candidates = ownCards.filter((c) => !c.faceDown && hasAnyCounter(c));
      return (
        <div className="space-y-1.5">
          <div className="text-xs font-bold text-text-primary">{t('CounterBanner.titleScholarSearch')}</div>
          <CounterChipList
            cards={candidates}
            cardMetaByName={cardMetaByName}
            emptyLabel={t('CounterBanner.noCandidates')}
            onPick={(cardId, cid) => props.onPickScholarSearch(prompt.sourceCardId, cardId, cid)}
          />
        </div>
      );
    }

    case 'proliferate': {
      const candidates = ownCards.filter((c) => !c.faceDown && hasAnyCounter(c));
      return (
        <div className="space-y-1.5">
          <div className="text-xs font-bold text-text-primary">
            {t('CounterBanner.titleProliferate', { source: prompt.sourceName })}
          </div>
          <div className="flex flex-wrap items-center gap-1">
            {candidates.length === 0 ? (
              <span className="text-[11px] text-text-muted">{t('CounterBanner.noCandidates')}</span>
            ) : (
              candidates.map((c) => (
                <PickerCardChip
                  key={c.id}
                  card={c}
                  cardMetaByName={cardMetaByName}
                  active={selectedIds.includes(c.id)}
                  label={`${c.name} (${formatCardCounters(c)})`}
                  onClick={() => toggleId(c.id)}
                />
              ))
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1">
            {candidates.length > 0 && (
              <button
                type="button"
                className={CHIP}
                onClick={() => setSelectedIds(candidates.map((c) => c.id))}
              >
                {t('CounterBanner.selectAll')}
              </button>
            )}
            <button
              type="button"
              className={PRIMARY_BTN}
              onClick={() => props.onConfirmProliferate(prompt.stackCardId, prompt.sourceName, selectedIds)}
            >
              {t('CounterBanner.confirmProliferate', { count: selectedIds.length })}
            </button>
          </div>
        </div>
      );
    }

    case 'ripples_phase_out': {
      const candidates = ownCards.filter((c) => prompt.candidateIds.includes(c.id));
      return (
        <div className="space-y-1.5">
          <div className="text-xs font-bold text-text-primary">{t('CounterBanner.titleRipplesPhaseOut')}</div>
          <div className="flex flex-wrap items-center gap-1">
            {candidates.map((c) => (
              <PickerCardChip
                key={c.id}
                card={c}
                cardMetaByName={cardMetaByName}
                active={selectedIds.includes(c.id)}
                onClick={() => toggleId(c.id)}
              />
            ))}
            <button
              type="button"
              className={PRIMARY_BTN}
              onClick={() => props.onConfirmRipplesPhaseOut(prompt.stackCardId, selectedIds)}
            >
              {t('CounterBanner.confirmPhaseOut', { count: selectedIds.length })}
            </button>
          </div>
        </div>
      );
    }
  }
}

export default function CounterManipulationBanner(props: CounterManipulationBannerProps) {
  const { t } = useTranslation();
  const { onDragHandlePointerDown, dragging } = useFloatingPromptDragHandle();
  if (!props.prompt) {
    return null;
  }
  const promptKey = `${props.prompt.kind}-${'sourceCardId' in props.prompt ? props.prompt.sourceCardId : props.prompt.stackCardId}`;

  return (
    <FloatingPromptItem
      order={20}
      role="status"
      ariaLabel={t('CounterBanner.label')}
      fallbackClassName="pointer-events-none fixed left-1/2 top-16 z-[285] flex max-w-[92vw] -translate-x-1/2 flex-col items-center"
    >
      <div
        data-testid="counter-manipulation-banner"
        onPointerDown={onDragHandlePointerDown}
        className={cx(
          'pointer-events-auto flex max-w-[600px] items-start gap-2.5 rounded-ui-md border border-accent/80',
          'bg-bg-surface/95 px-3 py-2 shadow-glow backdrop-blur-sm',
          onDragHandlePointerDown && (dragging ? 'cursor-grabbing' : 'cursor-grab'),
        )}
      >
        <SlidersHorizontal className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden />
        <div className="min-w-0 flex-1">
          <BannerBody key={promptKey} {...props} prompt={props.prompt} />
        </div>
        <button
          type="button"
          aria-label={t('CounterBanner.dismiss')}
          onClick={props.onDismiss}
          className={cx(
            'flex h-7 w-7 shrink-0 items-center justify-center rounded-ui-sm text-text-muted',
            'hover:bg-bg-elevated hover:text-text-primary',
            GAME_FOCUS_RING,
          )}
        >
          ×
        </button>
      </div>
    </FloatingPromptItem>
  );
}
