import { useTranslation } from 'react-i18next';

import type { CardSupportStatus } from '@autotrice/sockatrice';

import { useCardSupportOf } from './useDeckCardSupport';

const DOT_CLASS: Record<CardSupportStatus, string> = {
  automated: 'bg-emerald-400',
  partial: 'bg-amber-400',
  manual: 'border border-text-muted bg-transparent',
  no_script: 'border border-text-muted bg-transparent',
};

export const SUPPORT_LABEL_KEYS: Record<CardSupportStatus, string> = {
  automated: 'DeckCardSupport.automated',
  partial: 'DeckCardSupport.partial',
  manual: 'DeckCardSupport.manual',
  no_script: 'DeckCardSupport.manual',
};

/** A deck row's automation status (cockatrice-commander#656): a coloured dot, the server's reasons on hover. */
export function CardSupportDot({ name }: { name: string }) {
  const { t } = useTranslation();
  const support = useCardSupportOf(name);
  if (!support) {
    return null;
  }
  const label = t(SUPPORT_LABEL_KEYS[support.status]);
  const detail = [support.summary, ...support.reasons].filter(Boolean).join('\n')
    || (support.status === 'no_script' ? t('DeckCardSupport.noScript') : '');
  const text = detail ? `${label}\n${detail}` : label;
  return (
    <span
      role="img"
      aria-label={text.replace(/\n/g, '. ')}
      title={text}
      data-testid="card-support-dot"
      data-status={support.status}
      className={`inline-block h-2 w-2 shrink-0 rounded-full ${DOT_CLASS[support.status]}`}
    />
  );
}
