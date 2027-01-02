import { useMemo, useRef, useState } from 'react';
import { ChevronDown, Sparkles } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import type { EffectStaticInfo } from '@autotrice/sockatrice/generated';
import { games } from '@autotrice/data';
import { useAppSelector } from '@app/store';
import { Menu, type MenuAnchor } from '@app/components';
import { cx } from '@app/utils';

import { useCardPreviewActions } from '../ui/CardPreviewContext';
import { useGameId } from '../ui/GameIdContext';
import { GAME_FOCUS_RING } from '../ui/focusRing';
import { groupEffectLines, parseEffectLines, type EffectGroup } from './effectLines';

const NONE: readonly string[] = [];
const NO_DETAILS: readonly EffectStaticInfo[] = [];

const chipClass = cx(
  'flex h-7 shrink-0 items-center gap-1 rounded-ui-sm border border-border-subtle bg-bg-elevated px-1.5 coarse:h-10',
  'text-[11.5px] text-text-primary hover:border-accent board-motion transition-colors',
  GAME_FOCUS_RING,
);

const rowClass = cx(
  'flex w-full items-start gap-2 px-3 py-1.5 coarse:min-h-11 text-left text-sm text-text-secondary',
  'hover:bg-bg-elevated focus:bg-bg-elevated focus:outline-none',
  'board-motion transition-colors',
);

const sourceClass = 'font-semibold text-text-primary';

const durationPillClass =
  'ml-1 inline-flex shrink-0 items-center rounded-full border border-border-subtle bg-bg-elevated px-1.5 py-px '
  + 'align-middle text-[10px] font-medium text-text-secondary';

/** Static map so the i18n checker sees every duration key. */
const DURATION_KEYS = {
  endOfTurn: 'EffectsStatus.duration.endOfTurn',
  nextTurn: 'EffectsStatus.duration.nextTurn',
  endOfCombat: 'EffectsStatus.duration.endOfCombat',
} as const;

/** One effect group: its source (a card or an emblem) and every effect that source causes. */
function EffectGroupItem({ group }: { group: EffectGroup }) {
  const { t } = useTranslation();
  const { setHoveredCard, showCardInfo } = useCardPreviewActions();
  // Whether this row put the preview up, so leaving it never clears another card's preview.
  const previewing = useRef(false);
  const lookupName = group.lookupName ?? group.source;
  const card = { name: lookupName };
  // The first description keeps the ": " separator; later ones are continuation lines.
  const firstDescription = group.lines.findIndex((line) => line.description);

  const startPreview = () => {
    if (group.emblem) {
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
    if (!group.emblem) {
      showCardInfo(card);
    }
  };

  return (
    <div
      role="menuitem"
      tabIndex={-1}
      className={rowClass}
      data-effect-emblem={group.emblem ? 'true' : undefined}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget || (event.key !== 'Enter' && event.key !== ' ')) {
          return;
        }
        event.preventDefault();
        openCardInfo();
      }}
    >
      {group.emblem && <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent" aria-hidden="true" />}
      <span className="min-w-0 whitespace-normal">
        <span
          data-effect-source
          role={group.emblem ? undefined : 'button'}
          tabIndex={group.emblem ? undefined : 0}
          title={group.emblem ? undefined : t('EffectsStatus.lookup', { source: lookupName })}
          className={group.emblem ? sourceClass : cx(sourceClass, 'underline-offset-2 hover:underline', GAME_FOCUS_RING)}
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
          {group.source}
        </span>
        {group.lines.map((line, index) =>
          line.description ? (
            <span key={index} className="block text-text-muted" data-effect-kind={line.kind}>
              {index === firstDescription ? `: ${line.description}` : line.description}
              {line.duration && (
                <span data-effect-duration className={durationPillClass}>
                  {t(DURATION_KEYS[line.duration])}
                </span>
              )}
            </span>
          ) : null,
        )}
      </span>
    </div>
  );
}

/**
 * The lasting effects in force, from the server (cockatrice-commander#1225): emblems, until-end-of-turn and delayed
 * effects, grouped by the source that caused them. A chip in the turn bar with the count; clicking it lists the
 * groups, each split into the source and every effect it causes, with a pill naming the duration when the server
 * detail or text does. Prefers index-aligned `effect_static_details` from `Event_GameStateChanged` for emblem status,
 * source names containing ": ", card lookup names, `cardText` fallback, and end-step duty timing; falls back to line
 * parsing after string-only `Event_EffectsChanged` updates. A non-emblem source previews its card on hover/focus and
 * opens it on click. Renders nothing while none are in force.
 */
export default function EffectsStatus() {
  const { t } = useTranslation();
  const gameId = useGameId();
  const effects = useAppSelector((state) => (gameId != null ? games.Selectors.getEffects(state, gameId) : NONE));
  const effectDetails = useAppSelector(
    (state) => (gameId != null ? games.Selectors.getEffectStaticDetails(state, gameId) : NO_DETAILS),
  );
  const groups = useMemo(() => groupEffectLines(parseEffectLines(effects, effectDetails)), [effects, effectDetails]);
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
          {groups.map((group) => (
            <EffectGroupItem key={group.key} group={group} />
          ))}
        </Menu>
      )}
    </>
  );
}
