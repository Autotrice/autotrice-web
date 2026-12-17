import { useRef, useState } from 'react';
import { ChevronDown, Sparkles } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { games } from '@cockatrice/datatrice';
import { useAppSelector } from '@app/store';
import { Menu, MenuItem, type MenuAnchor } from '@app/components';
import { cx } from '@app/utils';

import { useGameId } from '../ui/GameIdContext';
import { GAME_FOCUS_RING } from '../ui/focusRing';

const NONE: readonly string[] = [];

const chipClass = cx(
  'flex h-7 shrink-0 items-center gap-1 rounded-ui-sm border border-border-subtle bg-bg-elevated px-1.5',
  'text-[11.5px] text-text-primary hover:border-accent board-motion transition-colors',
  GAME_FOCUS_RING,
);

/**
 * The lasting effects in force, from the server (cockatrice-commander#1225): emblems, until-end-of-turn and delayed
 * effects, one line each. A chip in the turn bar with the count; clicking it lists the lines. Renders nothing while
 * none are in force.
 */
export default function EffectsStatus() {
  const { t } = useTranslation();
  const gameId = useGameId();
  const effects = useAppSelector((state) => (gameId != null ? games.Selectors.getEffects(state, gameId) : NONE));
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
          {effects.map((line, index) => (
            // Each line is read-only: selecting it does nothing and keeps the list open.
            <MenuItem key={`${index}:${line}`} onSelect={() => {}} closeOnSelect={false}>
              <span className="whitespace-normal">{line}</span>
            </MenuItem>
          ))}
        </Menu>
      )}
    </>
  );
}
