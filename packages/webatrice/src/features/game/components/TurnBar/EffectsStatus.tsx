import { useMemo, useRef, useState } from 'react';
import { ChevronDown, Sparkles } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { games } from '@cockatrice/datatrice';
import { useAppSelector } from '@app/store';
import { Menu, type MenuAnchor } from '@app/components';
import { cx } from '@app/utils';

import { useCardPreviewActions } from '../ui/CardPreviewContext';
import { useGameId } from '../ui/GameIdContext';
import { GAME_FOCUS_RING } from '../ui/focusRing';
import { parseEffectLines, type EffectLine } from './effectLines';

const NONE: readonly string[] = [];

const chipClass = cx(
  'flex h-7 shrink-0 items-center gap-1 rounded-ui-sm border border-border-subtle bg-bg-elevated px-1.5',
  'text-[11.5px] text-text-primary hover:border-accent board-motion transition-colors',
  GAME_FOCUS_RING,
);

const rowClass = cx(
  'flex w-full items-start gap-2 px-3 py-1.5 text-left text-sm text-text-secondary',
  'hover:bg-bg-elevated focus:bg-bg-elevated focus:outline-none',
  'board-motion transition-colors',
);

const sourceClass = 'font-semibold text-text-primary';

/** One effect line: its source (a card or an emblem) and what the effect does. */
function EffectLineItem({ effect }: { effect: EffectLine }) {
  const { t } = useTranslation();
  const { setHoveredCard, showCardInfo } = useCardPreviewActions();
  // Whether this row put the preview up, so leaving it never clears another card's preview.
  const previewing = useRef(false);
  const card = { name: effect.source };

  const startPreview = () => {
    if (effect.emblem) {
      return;
    }
    previewing.current = true;
    setHoveredCard(card);
  };
  const stopPreview = () => {
    if (!previewing.current) {
      return;
    }
    previewing.current = false;
    setHoveredCard(null);
  };
  const openCardInfo = () => {
    if (!effect.emblem) {
      showCardInfo(card);
    }
  };

  return (
    <div
      role="menuitem"
      tabIndex={-1}
      className={rowClass}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget || (event.key !== 'Enter' && event.key !== ' ')) {
          return;
        }
        event.preventDefault();
        openCardInfo();
      }}
    >
      {effect.emblem && <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent" aria-hidden="true" />}
      <span className="min-w-0 whitespace-normal">
        <span
          data-effect-source
          role={effect.emblem ? undefined : 'button'}
          tabIndex={effect.emblem ? undefined : 0}
          title={effect.emblem ? undefined : t('EffectsStatus.lookup', { source: effect.source })}
          className={effect.emblem ? sourceClass : cx(sourceClass, 'underline-offset-2 hover:underline', GAME_FOCUS_RING)}
          onMouseEnter={startPreview}
          onMouseLeave={stopPreview}
          onFocus={startPreview}
          onBlur={stopPreview}
          onClick={openCardInfo}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' && event.key !== ' ') {
              return;
            }
            event.preventDefault();
            openCardInfo();
          }}
        >
          {effect.source}
        </span>
        {effect.description && <span className="text-text-muted">{`: ${effect.description}`}</span>}
      </span>
    </div>
  );
}

/**
 * The lasting effects in force, from the server (cockatrice-commander#1225): emblems, until-end-of-turn and delayed
 * effects, one line each. A chip in the turn bar with the count; clicking it lists the lines, each split into the
 * source that caused it and what it does. A non-emblem source previews its card on hover/focus and opens it on click.
 * Renders nothing while none are in force.
 */
export default function EffectsStatus() {
  const { t } = useTranslation();
  const gameId = useGameId();
  const effects = useAppSelector((state) => (gameId != null ? games.Selectors.getEffects(state, gameId) : NONE));
  const lines = useMemo(() => parseEffectLines(effects), [effects]);
  const [anchor, setAnchor] = useState<MenuAnchor | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  if (effects.length === 0) {
    return null;
  }
  const label = t('EffectsStatus.label');
  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={chipClass}
        title={effects.join('\n')}
        aria-haspopup="menu"
        aria-expanded={anchor != null}
        data-testid="effects-status"
        onClick={(event) => setAnchor({ rect: event.currentTarget.getBoundingClientRect(), placement: 'below' })}
      >
        <Sparkles className="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden="true" />
        <span className="font-medium">{t('EffectsStatus.count', { count: effects.length })}</span>
        <ChevronDown className="h-3 w-3 shrink-0 text-text-secondary" aria-hidden="true" />
      </button>
      {anchor && (
        <Menu anchor={anchor} label={label} onClose={() => setAnchor(null)} triggerRef={triggerRef} className="max-w-md">
          {lines.map((effect, index) => (
            <EffectLineItem key={`${index}:${effect.source}`} effect={effect} />
          ))}
        </Menu>
      )}
    </>
  );
}
