import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowDownToLine, Dices, Layers, MoreHorizontal, Plus, RotateCcw, Shuffle, type LucideIcon } from 'lucide-react';

import type { MenuAnchor } from '@app/components';
import { cx } from '@app/utils';

import { ContextMenuPopup, type ContextMenuItem } from '../context-menus/ContextMenu/ContextMenu';
import { usePlayerSeatContext } from '../ui/PlayerBoard/PlayerSeatContext';
import { useGameDialogActions } from '../ui/GameDialogActionsContext';
import { useGameReadOnly } from '../ui/GameReadOnlyContext';
import { useGameAffordances } from '../../hooks/useGameAffordances';
import { useGameId } from '../ui/GameIdContext';
import { useGameViewportContext } from '../ui/GameViewportContext';
import { GAME_FOCUS_RING } from '../ui/focusRing';
import { buildTrayActions, type TrayActionId } from './trayActionList';

const ACTION_KEYS = {
  untapAll: 'BoardTray.action.untapAll',
  draw: 'BoardTray.action.draw',
  shuffle: 'BoardTray.action.shuffle',
  drawN: 'BoardTray.action.drawN',
  rollDie: 'BoardTray.action.rollDie',
  createToken: 'BoardTray.action.createToken',
} as const satisfies Record<TrayActionId, string>;

const ICON: Record<TrayActionId, LucideIcon> = {
  untapAll: RotateCcw,
  draw: ArrowDownToLine,
  shuffle: Shuffle,
  drawN: Layers,
  rollDie: Dices,
  createToken: Plus,
};

export default function TrayActions({ extraMenuItems }: { extraMenuItems?: readonly ContextMenuItem[] } = {}) {
  const { t } = useTranslation();
  const gameId = useGameId();
  const readOnly = useGameReadOnly();
  const { isCompact, isMobile, isCoarsePointer } = useGameViewportContext();
  const showKeyHints = !isCompact && !isCoarsePointer;
  const { canRoll } = useGameAffordances(gameId ?? undefined);
  const { onRequestRollDie } = useGameDialogActions();
  const {
    cardCommands,
    deckCount,
    draw,
    menuShortcut,
    openCreateTokenDialog,
    openDrawCardsPrompt,
    zoneCommands,
  } = usePlayerSeatContext();

  const run: Record<TrayActionId, () => void> = {
    untapAll: () => cardCommands.untapAll(),
    draw: () => draw(1),
    shuffle: () => zoneCommands.shuffleLibrary(),
    drawN: () => openDrawCardsPrompt({ deckSize: deckCount }),
    rollDie: onRequestRollDie,
    createToken: openCreateTokenDialog,
  };
  const actions = buildTrayActions({ canAct: !readOnly, canRoll, deckCount });
  const menuItems: ContextMenuItem[] = [
    ...actions.map(({ id, shortcut, disabled }) => {
      const keys = menuShortcut(shortcut);
      return {
        label: t(ACTION_KEYS[id]),
        onClick: run[id],
        disabled,
        shortcut: keys.shortcut,
      };
    }),
    ...(extraMenuItems?.length ? [{ divider: true } as const, ...extraMenuItems] : []),
  ];
  const [anchor, setAnchor] = useState<MenuAnchor | null>(null);
  const menuButtonRef = useRef<HTMLButtonElement | null>(null);

  return (
    <>
      <div
        className={cx(
          'shrink-0 grid-cols-2 gap-1',
          isMobile ? 'hidden' : 'grid w-[clamp(176px,16vw,236px)]',
        )}
        role="group"
        aria-label={t('BoardTray.actions')}
      >
        {actions.map(({ id, shortcut, disabled }) => {
          const Icon = ICON[id];
          const keys = menuShortcut(shortcut);
          return (
            <button
              key={id}
              type="button"
              disabled={disabled}
              onClick={run[id]}
              aria-keyshortcuts={keys.keyShortcuts || undefined}
              className={cx(
                'flex min-h-0 flex-col items-start justify-center gap-0.5 rounded-ui-sm border border-border-subtle bg-bg-elevated/60 px-2',
                'text-[12px] font-medium text-text-primary hover:border-accent/60 disabled:cursor-not-allowed disabled:opacity-45',
                'board-motion transition-colors',
                GAME_FOCUS_RING,
              )}
            >
              <span className="flex items-center gap-1.5">
                <Icon size={14} className={cx('text-text-secondary', !showKeyHints && 'shrink-0')} aria-hidden />
                {showKeyHints
                  ? t(ACTION_KEYS[id])
                  : <span className="min-w-0 text-left text-[11px] leading-[1.1]">{t(ACTION_KEYS[id])}</span>}
              </span>
              {showKeyHints && keys.shortcut && <span className="font-mono text-[10px] text-text-muted">{keys.shortcut}</span>}
            </button>
          );
        })}
      </div>
      {isMobile && (
        <>
          <button
            ref={menuButtonRef}
            type="button"
            aria-label={t('BoardTray.actions')}
            aria-haspopup="menu"
            aria-expanded={anchor != null}
            onClick={(e) => setAnchor(
              anchor ? null : { rect: e.currentTarget.getBoundingClientRect(), placement: 'below' },
            )}
            className={cx(
              'flex h-8 w-8 shrink-0 items-center justify-center rounded-ui-sm border border-border-subtle',
              'bg-bg-elevated/60 text-text-secondary hover:border-accent/60',
              'board-motion transition-colors',
              GAME_FOCUS_RING,
            )}
          >
            <MoreHorizontal size={15} aria-hidden />
          </button>
          {anchor && (
            <ContextMenuPopup
              items={menuItems}
              anchor={anchor}
              label={t('BoardTray.actions')}
              onClose={() => setAnchor(null)}
              triggerRef={menuButtonRef}
            />
          )}
        </>
      )}
    </>
  );
}
