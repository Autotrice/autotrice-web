import { useState } from 'react';
import { Compass } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cx } from '@app/utils';

import {
  describeLandSearchTarget,
  matchesLandSearch,
  type LandSearchSpec,
} from '../SeatCard/landSearchRules';
import { FloatingPromptItem, useFloatingPromptDragHandle } from '../FloatingPromptStack';
import { GAME_FOCUS_RING } from '../focusRing';
import { PickerCardChip } from './PickerCardChip';
import type { BattlefieldCardViewModel, PlayerCardViewModel } from './playerBoard.types';
import type { LandSearchPrompt } from './useLandSearch';
import type { SeatCardMeta } from './useSeatCardMetadata';

export interface LandSearchBannerProps {
  prompt: LandSearchPrompt | null;
  ownCards: readonly BattlefieldCardViewModel[];
  revealedLibraryCards: readonly PlayerCardViewModel[];
  cardMetaByName: ReadonlyMap<string, SeatCardMeta>;
  onCrackFetchland: (card: BattlefieldCardViewModel, replaceActive: boolean) => void;
  onStartRamp: (stackCard: PlayerCardViewModel, replaceActive: boolean) => void;
  onConfirmSearch: (
    spec: LandSearchSpec,
    battlefieldIds: readonly string[],
    handIds: readonly string[],
    stackCardId?: string,
  ) => void;
  onFailToFind: (spec: LandSearchSpec, stackCardId?: string) => void;
  onDismiss: () => void;
}

const CHIP = cx(
  'rounded-ui-sm border border-border-subtle bg-bg-base px-2 py-1 text-[11px] font-semibold',
  'text-text-primary hover:border-accent hover:bg-bg-elevated',
  GAME_FOCUS_RING,
);

const CHIP_ACTIVE = 'border-accent bg-accent/20 text-accent';

const PRIMARY_BTN = cx(
  'rounded-ui-sm bg-accent px-2.5 py-1 text-[11px] font-bold text-text-on-accent',
  'hover:bg-accent-hover',
  GAME_FOCUS_RING,
);

function SearchLibraryBody({
  spec,
  stackCardId,
  revealedLibraryCards,
  cardMetaByName,
  onConfirmSearch,
  onFailToFind,
}: {
  spec: LandSearchSpec;
  stackCardId?: string;
  revealedLibraryCards: readonly PlayerCardViewModel[];
  cardMetaByName: ReadonlyMap<string, SeatCardMeta>;
  onConfirmSearch: LandSearchBannerProps['onConfirmSearch'];
  onFailToFind: LandSearchBannerProps['onFailToFind'];
}) {
  const { t } = useTranslation();
  const [battlefieldId, setBattlefieldId] = useState<string | null>(null);
  const [handId, setHandId] = useState<string | null>(null);
  const [singleDest, setSingleDest] = useState<'battlefield' | 'hand'>('battlefield');

  const matching = revealedLibraryCards.filter((c) => matchesLandSearch(c, cardMetaByName.get(c.name), spec));
  const targetDesc = describeLandSearchTarget(spec);
  const isSplit = !spec.chooseDestination && spec.toBattlefield > 0 && spec.toHand > 0;

  if (revealedLibraryCards.length === 0) {
    return (
      <div className="space-y-1.5">
        <div className="text-xs font-bold text-text-primary">
          {t('LandSearchBanner.searchTitle', { source: spec.sourceName, target: targetDesc })}
        </div>
        <div className="flex items-center gap-2">
          <span className="text-[11px] text-text-muted">{t('LandSearchBanner.loadingLibrary')}</span>
          <button type="button" className={CHIP} onClick={() => onFailToFind(spec, stackCardId)}>
            {t('LandSearchBanner.failToFind')}
          </button>
        </div>
      </div>
    );
  }

  if (matching.length === 0) {
    return (
      <div className="space-y-1.5">
        <div className="text-xs font-bold text-text-primary">
          {t('LandSearchBanner.searchTitle', { source: spec.sourceName, target: targetDesc })}
        </div>
        <div className="flex items-center gap-2">
          <span className="text-[11px] text-text-muted">{t('LandSearchBanner.noMatchingLands')}</span>
          <button type="button" className={PRIMARY_BTN} onClick={() => onFailToFind(spec, stackCardId)}>
            {t('LandSearchBanner.failToFind')}
          </button>
        </div>
      </div>
    );
  }

  if (!isSplit) {
    const toBattlefield = spec.chooseDestination ? singleDest === 'battlefield' : spec.toBattlefield > 0;
    const toHand = spec.chooseDestination ? singleDest === 'hand' : spec.toHand > 0;
    return (
      <div className="space-y-1.5">
        <div className="text-xs font-bold text-text-primary">
          {t('LandSearchBanner.searchTitle', { source: spec.sourceName, target: targetDesc })}
        </div>
        {spec.chooseDestination && (
          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              className={cx(CHIP, singleDest === 'battlefield' && CHIP_ACTIVE)}
              onClick={() => setSingleDest('battlefield')}
            >
              {t('LandSearchBanner.destBattlefieldTapped')}
            </button>
            <button
              type="button"
              className={cx(CHIP, singleDest === 'hand' && CHIP_ACTIVE)}
              onClick={() => setSingleDest('hand')}
            >
              {t('LandSearchBanner.destHand')}
            </button>
          </div>
        )}
        <div className="flex max-h-36 flex-wrap items-center gap-1 overflow-y-auto">
          {matching.map((c) => {
            const meta = cardMetaByName.get(c.name);
            const willEnterTapped = spec.entersTapped || Boolean(meta?.cipt);
            return (
              <PickerCardChip
                key={c.id}
                card={c}
                cardMetaByName={cardMetaByName}
                label={
                  willEnterTapped && toBattlefield
                    ? `${c.name} ${t('LandSearchBanner.entersTappedTag')}`
                    : c.name
                }
                onClick={() =>
                  onConfirmSearch(
                    spec,
                    toBattlefield ? [c.id] : [],
                    toHand ? [c.id] : [],
                    stackCardId,
                  )}
              />
            );
          })}
          <button type="button" className={CHIP} onClick={() => onFailToFind(spec, stackCardId)}>
            {t('LandSearchBanner.failToFind')}
          </button>
        </div>
      </div>
    );
  }

  const bfChoices = matching.filter((c) => c.id !== handId);
  const handChoices = matching.filter((c) => c.id !== battlefieldId);

  return (
    <div className="space-y-1.5">
      <div className="text-xs font-bold text-text-primary">
        {t('LandSearchBanner.searchTitle', { source: spec.sourceName, target: targetDesc })}
      </div>
      <div className="space-y-1">
        <div className="text-[11px] font-semibold text-text-secondary">
          {t('LandSearchBanner.pickBattlefieldTapped')}
        </div>
        <div className="flex max-h-20 flex-wrap items-center gap-1 overflow-y-auto">
          {bfChoices.map((c) => (
            <PickerCardChip
              key={`bf-${c.id}`}
              card={c}
              cardMetaByName={cardMetaByName}
              active={battlefieldId === c.id}
              onClick={() => setBattlefieldId((cur) => (cur === c.id ? null : c.id))}
            />
          ))}
        </div>
      </div>
      <div className="space-y-1">
        <div className="text-[11px] font-semibold text-text-secondary">{t('LandSearchBanner.pickHand')}</div>
        <div className="flex max-h-20 flex-wrap items-center gap-1 overflow-y-auto">
          {handChoices.map((c) => (
            <PickerCardChip
              key={`hand-${c.id}`}
              card={c}
              cardMetaByName={cardMetaByName}
              active={handId === c.id}
              onClick={() => setHandId((cur) => (cur === c.id ? null : c.id))}
            />
          ))}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
        <button
          type="button"
          className={PRIMARY_BTN}
          onClick={() =>
            onConfirmSearch(
              spec,
              battlefieldId ? [battlefieldId] : [],
              handId ? [handId] : [],
              stackCardId,
            )}
        >
          {t('LandSearchBanner.confirmSplit')}
        </button>
        <button type="button" className={CHIP} onClick={() => onFailToFind(spec, stackCardId)}>
          {t('LandSearchBanner.failToFind')}
        </button>
      </div>
    </div>
  );
}

export default function LandSearchBanner({
  prompt,
  ownCards,
  revealedLibraryCards,
  cardMetaByName,
  onCrackFetchland,
  onStartRamp,
  onConfirmSearch,
  onFailToFind,
  onDismiss,
}: LandSearchBannerProps) {
  const { t } = useTranslation();
  const { onDragHandlePointerDown, dragging } = useFloatingPromptDragHandle();

  if (!prompt) {
    return null;
  }

  return (
    <FloatingPromptItem
      order={15}
      role="status"
      ariaLabel={t('LandSearchBanner.label')}
      fallbackClassName="pointer-events-none fixed left-1/2 top-16 z-[286] flex max-w-[92vw] -translate-x-1/2 flex-col items-center"
    >
      <div
        data-testid="land-search-banner"
        onPointerDown={onDragHandlePointerDown}
        className={cx(
          'pointer-events-auto flex max-w-[600px] items-start gap-2.5 rounded-ui-md border border-accent/80',
          'bg-bg-surface/95 px-3 py-2 shadow-glow backdrop-blur-sm',
          onDragHandlePointerDown && (dragging ? 'cursor-grabbing' : 'cursor-grab'),
        )}
      >
        <Compass className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden />

        <div className="min-w-0 flex-1">
          {prompt.kind === 'confirm_fetch' && (() => {
            const card = ownCards.find((c) => c.id === prompt.cardId);
            const target = describeLandSearchTarget(prompt.spec);
            return (
              <div className="flex flex-wrap items-center gap-2">
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-bold text-text-primary">
                    {t('LandSearchBanner.confirmFetchTitle', { card: prompt.cardName })}
                  </div>
                  <div className="text-[11px] text-text-secondary">
                    {prompt.spec.lifeCost > 0
                      ? t('LandSearchBanner.confirmFetchWithLife', { life: prompt.spec.lifeCost, target })
                      : t('LandSearchBanner.confirmFetchFree', { target })}
                  </div>
                </div>
                {card && (
                  <button
                    type="button"
                    className={PRIMARY_BTN}
                    onClick={() => onCrackFetchland(card, true)}
                  >
                    {t('LandSearchBanner.crackAndSearch')}
                  </button>
                )}
              </div>
            );
          })()}

          {prompt.kind === 'confirm_ramp' && (
            <div className="flex flex-wrap items-center gap-2">
              <div className="text-xs font-bold text-text-primary">
                {t('LandSearchBanner.confirmRampTitle', {
                  card: prompt.spec.sourceName,
                  target: describeLandSearchTarget(prompt.spec),
                })}
              </div>
              <button
                type="button"
                className={PRIMARY_BTN}
                onClick={() => onStartRamp({ id: prompt.stackCardId, name: prompt.spec.sourceName, scryfallId: '' }, true)}
              >
                {t('LandSearchBanner.searchLibrary')}
              </button>
            </div>
          )}

          {prompt.kind === 'search_library' && (
            <SearchLibraryBody
              key={`${prompt.spec.sourceName}-${prompt.stackCardId ?? 'bf'}`}
              spec={prompt.spec}
              stackCardId={prompt.stackCardId}
              revealedLibraryCards={revealedLibraryCards}
              cardMetaByName={cardMetaByName}
              onConfirmSearch={onConfirmSearch}
              onFailToFind={onFailToFind}
            />
          )}
        </div>

        <button
          type="button"
          aria-label={t('LandSearchBanner.dismiss')}
          onClick={onDismiss}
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
