import { useTranslation } from 'react-i18next';
import { Ban, CircleCheck, CircleHelp, Loader2 } from 'lucide-react';

import { Chip } from '@app/components';

import { formatDisplayLabel } from '../../deckSummary';
import type { DeckLegalityStatus } from '../../deckLegality';
import { SEALED_MIN_MAIN } from '../../prerelease/sealedValidation';

export interface DeckLegalitySummaryProps {
  format: string;
  status: DeckLegalityStatus;
  illegalCount: number;
  unknownCount: number;
  loading: boolean;
  /** Prerelease decks: cards in the main deck; shows the sealed summary instead of format legality. */
  sealedMainCount?: number;
  /** Sealed Commander: the deck size checked (100), and how many main-deck cards are marked commander. */
  sealedTarget?: number;
  sealedAtLeast?: boolean;
  sealedCommanderCount?: number;
}

export function DeckLegalitySummary({
  format, status, illegalCount, unknownCount, loading, sealedMainCount, sealedTarget, sealedAtLeast, sealedCommanderCount,
}: DeckLegalitySummaryProps) {
  const { t } = useTranslation();
  if (sealedMainCount !== undefined && status !== 'none') {
    const target = sealedTarget ?? SEALED_MIN_MAIN;
    const short = sealedMainCount < target;
    const commander = sealedCommanderCount !== undefined;
    const text = illegalCount > 0
      ? t('DeckLegality.sealed.notFromPool', { count: illegalCount })
      : commander && sealedCommanderCount < 1
        ? t('DeckLegality.sealed.noCommander')
        : commander
          ? sealedAtLeast
            ? t('DeckLegality.sealed.minimum', { count: sealedMainCount, min: target })
            : t('DeckLegality.sealed.exact', { count: sealedMainCount, size: target })
          : short
            ? t('DeckLegality.sealed.short', { count: sealedMainCount, min: target })
            : t('DeckLegality.sealed.legal', { count: sealedMainCount });
    return (
      <span role="status" className="inline-flex items-center gap-1.5">
        <Chip tone={status === 'legal' ? 'success' : 'danger'} icon={status === 'legal' ? <CircleCheck size={12} /> : <Ban size={12} />}>
          {text}
        </Chip>
        {illegalCount > 0 && short && (
          <span className="text-[11px] text-text-muted">
            {t('DeckLegality.sealed.short', { count: sealedMainCount, min: target })}
          </span>
        )}
      </span>
    );
  }
  if (status === 'none' && !loading) {
    return null;
  }
  const formatLabel = formatDisplayLabel(format, t);
  const unchecked = !loading && status !== 'unavailable' && unknownCount > 0
    ? t('DeckLegality.unchecked', { count: unknownCount })
    : undefined;

  let chip;
  if (loading) {
    chip = <Chip icon={<Loader2 size={12} className="animate-spin" />}>{t('DeckLegality.checking')}</Chip>;
  } else if (status === 'unavailable') {
    chip = <Chip icon={<CircleHelp size={12} />}>{t('DeckLegality.unavailable', { format: formatLabel })}</Chip>;
  } else if (status === 'illegal') {
    chip = (
      <Chip tone="danger" icon={<Ban size={12} />} title={unchecked}>
        {t('DeckLegality.illegal', { count: illegalCount, format: formatLabel })}
      </Chip>
    );
  } else {
    chip = (
      <Chip tone="success" icon={<CircleCheck size={12} />} title={unchecked}>
        {t('DeckLegality.legal', { format: formatLabel })}
      </Chip>
    );
  }

  return (
    <span role="status" className="inline-flex items-center gap-1.5">
      {chip}
      {unchecked && <span className="text-[11px] text-text-muted">{unchecked}</span>}
    </span>
  );
}
