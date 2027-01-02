import { useTranslation } from 'react-i18next';
import { ArrowDownToLine, CopyPlus, Dices, Layers, Plus, RotateCcw, Shuffle, type LucideIcon } from 'lucide-react';

import { cx } from '@app/utils';

import { useSeatCommandsContext, useSeatZonesContext } from '../ui/PlayerBoard/PlayerSeatContext';
import { useGameDialogActions } from '../ui/GameDialogActionsContext';
import { useGameActionsLocked } from '../ui/GameReadOnlyContext';
import { useGameAffordances } from '../../hooks/useGameAffordances';
import { useGameId } from '../ui/GameIdContext';
import { useGameViewportContext } from '../ui/GameViewportContext';
import { GAME_FOCUS_RING } from '../ui/focusRing';
import { useTokenBudgetRemaining } from '../../hooks/dialogs/tokenSendBudget';
import { buildTrayActions, type TrayActionId } from './trayActionList';

const ACTION_KEYS = {
  untapAll: 'BoardTray.action.untapAll',
  draw: 'BoardTray.action.draw',
  shuffle: 'BoardTray.action.shuffle',
  drawN: 'BoardTray.action.drawN',
  rollDie: 'BoardTray.action.rollDie',
  createToken: 'BoardTray.action.createToken',
  repeatToken: 'BoardTray.action.repeatToken',
} as const satisfies Record<TrayActionId, string>;

const ICON: Record<TrayActionId, LucideIcon> = {
  untapAll: RotateCcw,
  draw: ArrowDownToLine,
  shuffle: Shuffle,
  drawN: Layers,
  rollDie: Dices,
  createToken: Plus,
  repeatToken: CopyPlus,
};

export default function TrayActions() {
  const { t } = useTranslation();
  const gameId = useGameId();
  const readOnly = useGameActionsLocked();
  const { isCompact, isCoarsePointer } = useGameViewportContext();
  const showKeyHints = !isCompact && !isCoarsePointer;
  const { canRoll } = useGameAffordances(gameId ?? undefined);
  const { onRequestRollDie } = useGameDialogActions();
  const {
    cardCommands,
    draw,
    lastToken,
    menuShortcut,
    openCreateTokenDialog,
    openDrawCardsPrompt,
    openTokenCountPrompt,
    zoneCommands,
  } = useSeatCommandsContext();
  const { deckCount } = useSeatZonesContext();

  const run: Record<TrayActionId, () => void> = {
    untapAll: () => cardCommands.untapAll(),
    draw: () => draw(1),
    shuffle: () => zoneCommands.shuffleLibrary(),
    drawN: () => openDrawCardsPrompt({ deckSize: deckCount }),
    rollDie: onRequestRollDie,
    createToken: openCreateTokenDialog,
    repeatToken: () => lastToken && openTokenCountPrompt({ request: lastToken, initial: 1 }),
  };
  const canCreateTokens = useTokenBudgetRemaining() > 0;
  const actions = buildTrayActions({ canAct: !readOnly, canRoll, deckCount, hasLastToken: lastToken != null, canCreateTokens });

  return (
    <div className="grid w-[clamp(176px,16vw,236px)] shrink-0 grid-cols-2 gap-1" role="group" aria-label={t('BoardTray.actions')}>
      {actions.map(({ id, shortcut, disabled }) => {
        const Icon = ICON[id];
        const label = id === 'repeatToken' && lastToken
          ? t('BoardTray.action.repeatTokenNamed', { name: lastToken.name })
          : t(ACTION_KEYS[id]);
        const keys = menuShortcut(shortcut);
        return (
          <button
            key={id}
            title={id === 'repeatToken' ? (lastToken && !canCreateTokens ? t('BoardTray.action.repeatTokenWait') : label) : undefined}
            type="button"
            disabled={disabled}
            onClick={run[id]}
            aria-keyshortcuts={keys.keyShortcuts || undefined}
            className={cx(
              id === 'repeatToken' && 'col-span-2 min-w-0',
              'flex min-h-0 flex-col items-start justify-center gap-0.5 rounded-ui-sm border border-border-subtle bg-bg-elevated/60 px-2',
              'text-[12px] font-medium text-text-primary hover:border-accent/60 disabled:cursor-not-allowed disabled:opacity-45',
              'board-motion transition-colors',
              GAME_FOCUS_RING,
            )}
          >
            <span className="flex min-w-0 max-w-full items-center gap-1.5 truncate">
              <Icon size={14} className={cx('text-text-secondary', !showKeyHints && 'shrink-0')} aria-hidden />
              {showKeyHints
                ? label
                : <span className="min-w-0 text-left text-[11px] leading-[1.1]">{label}</span>}
            </span>
            {showKeyHints && keys.shortcut && <span className="font-mono text-[10px] text-text-muted">{keys.shortcut}</span>}
          </button>
        );
      })}
    </div>
  );
}
