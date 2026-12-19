import { useState } from 'react';
import { Sparkles } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cx } from '@app/utils';

import { eligibleForestTargets } from '../SeatCard/enchantressRules';
import { ManaPipCircle } from '../SeatCard/ManaIndicator';
import { WUBRG_ORDER, type WubrgColor } from '../SeatCard/manaIndicators';
import { FloatingPromptItem, useFloatingPromptDragHandle } from '../FloatingPromptStack';
import { GAME_FOCUS_RING } from '../focusRing';
import { PickerCardChip } from './PickerCardChip';
import type { BattlefieldCardViewModel } from './playerBoard.types';
import type { EnchantressPrompt } from './useEnchantressPayoffs';
import type { SeatCardMeta } from './useSeatCardMetadata';

export interface EnchantressPayoffBannerProps {
  prompt: EnchantressPrompt | null;
  ownCards?: readonly BattlefieldCardViewModel[];
  cardMetaByName: ReadonlyMap<string, SeatCardMeta>;
  onConfirmUtopiaSprawl?: (sourceCardId: string, forestCardId: string | null, color: WubrgColor) => void;
  onDismiss: () => void;
}

const CHIP = cx(
  'rounded-ui-sm border border-border-subtle bg-bg-base px-2 py-1 text-[11px] font-semibold',
  'text-text-primary hover:border-accent hover:bg-bg-elevated',
  GAME_FOCUS_RING,
);

const EMPTY_OWN_CARDS: readonly BattlefieldCardViewModel[] = [];

function UtopiaSprawlBody({
  sourceCardId,
  ownCards,
  cardMetaByName,
  onConfirm,
}: {
  sourceCardId: string;
  ownCards: readonly BattlefieldCardViewModel[];
  cardMetaByName: ReadonlyMap<string, SeatCardMeta>;
  onConfirm: (sourceCardId: string, forestCardId: string | null, color: WubrgColor) => void;
}) {
  const { t } = useTranslation();
  const sprawl = ownCards.find((c) => c.id === sourceCardId);
  const forests = eligibleForestTargets(ownCards, cardMetaByName);
  const attachedId = sprawl?.attachTargetCardId != null ? String(sprawl.attachTargetCardId) : null;
  const initialForestId = (attachedId && forests.some((f) => f.id === attachedId) ? attachedId : forests[0]?.id) ?? null;
  const [forestId, setForestId] = useState<string | null>(initialForestId);

  const colorLabel = (color: WubrgColor) => {
    switch (color) {
      case 'W': return t('PlayerInfoPanel.mana.W');
      case 'U': return t('PlayerInfoPanel.mana.U');
      case 'B': return t('PlayerInfoPanel.mana.B');
      case 'R': return t('PlayerInfoPanel.mana.R');
      case 'G': return t('PlayerInfoPanel.mana.G');
    }
  };

  return (
    <div className="space-y-1.5">
      <div className="text-xs font-bold text-text-primary">{t('EnchantressBanner.utopiaSprawlTitle')}</div>
      <div className="flex flex-wrap items-center gap-1">
        <span className="text-[11px] font-semibold text-text-muted">{t('EnchantressBanner.utopiaPickForest')}</span>
        {forests.length === 0 ? (
          <span className="text-[11px] text-text-muted">{t('EnchantressBanner.utopiaNoForests')}</span>
        ) : (
          forests.map((f) => (
            <PickerCardChip
              key={`f-${f.id}`}
              card={f}
              cardMetaByName={cardMetaByName}
              active={forestId === f.id}
              onClick={() => setForestId(f.id)}
            />
          ))
        )}
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-[11px] font-semibold text-text-muted">{t('EnchantressBanner.utopiaPickColor')}</span>
        {WUBRG_ORDER.map((color) => {
          const label = colorLabel(color);
          return (
            <button
              key={color}
              type="button"
              aria-label={label}
              className={cx(CHIP, 'inline-flex items-center gap-1')}
              onClick={() => onConfirm(sourceCardId, forestId, color)}
            >
              <ManaPipCircle pip={{ kind: 'color', color }} size={14} />
              <span>{label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export default function EnchantressPayoffBanner(props: EnchantressPayoffBannerProps) {
  const { t } = useTranslation();
  const { onDragHandlePointerDown, dragging } = useFloatingPromptDragHandle();
  const {
    prompt,
    ownCards = EMPTY_OWN_CARDS,
    cardMetaByName,
  } = props;

  if (!prompt) {
    return null;
  }

  return (
    <FloatingPromptItem
      order={25}
      role="status"
      ariaLabel={t('EnchantressBanner.label')}
      fallbackClassName="pointer-events-none fixed left-1/2 top-16 z-[287] flex max-w-[92vw] -translate-x-1/2 flex-col items-center"
    >
      <div
        data-testid="enchantress-payoff-banner"
        onPointerDown={onDragHandlePointerDown}
        className={cx(
          'pointer-events-auto flex max-w-[600px] items-start gap-2.5 rounded-ui-md border border-accent/80',
          'bg-bg-surface/95 px-3 py-2 shadow-glow backdrop-blur-sm',
          onDragHandlePointerDown && (dragging ? 'cursor-grabbing' : 'cursor-grab'),
        )}
      >
        <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden />

        <div className="min-w-0 flex-1">
          {props.onConfirmUtopiaSprawl && (
            <UtopiaSprawlBody
              key={prompt.sourceCardId}
              sourceCardId={prompt.sourceCardId}
              ownCards={ownCards}
              cardMetaByName={cardMetaByName}
              onConfirm={props.onConfirmUtopiaSprawl}
            />
          )}
        </div>

        <button
          type="button"
          aria-label={t('EnchantressBanner.dismiss')}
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
