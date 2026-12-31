import { Layers, LayoutGrid, PanelBottom, PanelRightOpen, Play, StepForward } from 'lucide-react';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';

import { games } from '@autotrice/data';
import { Button, usePushToast } from '@app/components';
import { useMenuShortcut } from '@app/feature-widgets/shortcuts';
import { useAppSelector } from '@app/store';
import { cx } from '@app/utils';

import { formatElapsed } from '../ChatLog/useGameLog';
import PhaseTrack from '../PhaseTrack/PhaseTrack';
import { useNextPhaseAction } from '../PhaseTrack/useNextPhaseAction';
import { useCardPreviewActions } from '../ui/CardPreviewContext';
import { useBoardLayoutControls } from '../ui/BoardLayoutContext';
import { useGameViewportContext } from '../ui/GameViewportContext';
import { useGameId } from '../ui/GameIdContext';
import { useGameReadOnly } from '../ui/GameReadOnlyContext';
import { GAME_FOCUS_RING } from '../ui/focusRing';
import { useElementWidth } from '../../hooks/useElementWidth';
import CommanderStatus from './CommanderStatus';
import TurnQueueStatus from './TurnQueueStatus';
import EffectsStatus from './EffectsStatus';
import MatchStatus from './MatchStatus';
import SeatSwitcher from '../TestPlayers/SeatSwitcher';
import { useTurnBar } from './useTurnBar';
import type { WaitingOnDetail } from './waitingOn';
import TurnControlStatus from '../TurnControl/TurnControlStatus';

/** The short action line after "Waiting on ...". */
function waitingOnDetailText(detail: WaitingOnDetail, t: TFunction, cardName?: string): string {
  switch (detail.kind) {
    case 'prompt':
      return cardName
        ? t('TurnBar.waitingOnPromptCard', { card: cardName })
        : t('TurnBar.waitingOnPrompt');
    case 'attackers':
      return t('TurnBar.waitingOnAttackers');
    case 'blockers':
      return detail.total != null && detail.total > 1
        ? t('TurnBar.waitingOnBlockersLocked', { confirmed: detail.confirmed ?? 0, total: detail.total })
        : t('TurnBar.waitingOnBlockers');
    case 'damage':
      return t('TurnBar.waitingOnDamage');
    case 'priority':
      return t('TurnBar.waitingOnPriority');
    case 'keepHand':
      return t('TurnBar.waitingOnKeepHand');
  }
}

/** Below this the bar scrolls as a whole, as on compact screens: strips of their own would be slivers. */
const NARROW_BAR_PX = 720;

// A bar beside the side panel in a 1280px or 1366px window has too little room for everything: the key hints go
// first (the buttons' aria-keyshortcuts keep them), then the clock, which the chat panel shows too. The
// "Waiting on ..." line needs the hints' room a little earlier.
const KEY_HINT = 'font-mono text-[10px] opacity-80 [@container(max-width:999px)]:hidden';
const KEY_HINT_WHILE_WAITING = '[@container(max-width:1099px)]:hidden';
const NARROW_BAR_HIDES_CLOCK = '[@container(max-width:899px)]:hidden';

// What stands before and after the phases scrolls in a strip of its own when the bar is too full. The padding
// leaves room for the focus rings, which the strips would clip.
const STRIP = 'flex items-center overflow-x-auto -mx-[3px] p-[3px] [scrollbar-width:thin]';
/** Land plays, designations, effects, the layout switch and the stack: gives way first, but keeps room for a button. */
const DETAILS_STRIP = `${STRIP} min-w-[8.25rem] shrink-[1000000] gap-2.5`;
/** Whose turn it is, turn control and "Waiting on ...": gives way next, down to the turn pill. */
const TURN_STRIP = `${STRIP} min-w-[6.5rem] shrink gap-2`;

export default function TurnBar() {
  const { t } = useTranslation();
  const gameId = useGameId();
  const readOnly = useGameReadOnly();
  const {
    activePlayerName, isLocalTurn, elapsedSeconds, stack, waitingOn, waitingOnPlayerName, waitingOnPlayerNames,
    landPlays, canPassTurn, passIsActivePlayers, handlePass,
  } = useTurnBar(gameId ?? undefined);
  const { setHoveredCard, showCardInfo } = useCardPreviewActions();
  const { isCompact, isMobile, isCoarsePointer, dockDrawerOpen, toggleDockDrawer } = useGameViewportContext();
  const barRef = useRef<HTMLDivElement>(null);
  const barWidth = useElementWidth(barRef);
  const isNarrow = !isCompact && !isCoarsePointer && barWidth > 0 && barWidth < NARROW_BAR_PX;
  // Compact, touch and very narrow bars scroll as a whole, with the turn actions pinned. Elsewhere the turn actions
  // keep their room, and the rest gives way.
  const barScrolls = isCompact || isCoarsePointer || isNarrow;
  // Touch and compact screens have no keyboard to hint at; aria-keyshortcuts still carries them.
  const showKeyHints = !barScrolls;
  const keyHintClass = cx(KEY_HINT, waitingOn && KEY_HINT_WHILE_WAITING);
  const boardLayout = useBoardLayoutControls();
  const passKeys = useMenuShortcut()('game.endTurn');
  const nextPhaseKeys = useMenuShortcut()('game.nextPhaseAction');
  const nextPhase = useNextPhaseAction(gameId ?? undefined);
  const pushToast = usePushToast();
  const passToastRef = useRef<{ close: () => void } | null>(null);
  const passTitle = canPassTurn
    ? t('PhaseTrack.passTitle')
    : passIsActivePlayers && activePlayerName
      ? t('TurnBar.passOnlyActive', { name: activePlayerName })
      : t('TurnBar.passDisabled');
  // Touch has no hover for the title, so a press on the button while it is off says why.
  const handlePassPress = () => {
    passToastRef.current?.close();
    passToastRef.current = null;
    if (canPassTurn) {
      handlePass();
    } else {
      passToastRef.current = pushToast(passTitle, { severity: 'info', sessionScoped: true });
    }
  };
  const turnNumber = useAppSelector((state) => (gameId != null ? games.Selectors.getTurnNumber(state, gameId) : undefined));
  const extraPhaseCount = useAppSelector((state) =>
    gameId != null ? games.Selectors.getExtraPhases(state, gameId).length : 0,
  );
  const waitingOnLabel = waitingOn
    ? waitingOn.local
      ? t('TurnBar.waitingOnYou')
      : waitingOnPlayerNames.length > 2
        ? t('TurnBar.waitingOnPlayers', { count: waitingOnPlayerNames.length })
        : waitingOnPlayerName
          ? t('TurnBar.waitingOnPlayer', { name: waitingOnPlayerNames.join(', ') })
          : t('TurnBar.waitingOnUnnamed')
    : undefined;
  const waitingOnTitleLabel = waitingOnPlayerNames.length > 1
    ? t('TurnBar.waitingOnPlayer', { name: waitingOnPlayerNames.join(', ') })
    : waitingOnLabel;
  const waitingOnDetail = waitingOn ? waitingOnDetailText(waitingOn.detail, t, waitingOn.cardName) : undefined;

  return (
    <div
      ref={barRef}
      data-testid="turn-bar"
      data-local-turn={isLocalTurn ? 'true' : undefined}
      className={cx(
        'game__turnbar flex h-11 coarse:h-12 min-w-0 shrink-0 items-center gap-2.5 whitespace-nowrap px-2.5 board-motion transition-colors',
        // Game.css scrolls compact and touch bars. The scroll padding keeps a focused item clear of the pinned actions.
        isNarrow && 'overflow-x-auto overflow-y-hidden scroll-pr-[14rem] [scrollbar-width:thin]',
        !barScrolls && '[container-type:inline-size]',
        isLocalTurn
          ? 'border-b-2 border-b-accent bg-accent/10'
          : 'border-b border-border-subtle bg-bg-surface',
      )}
    >
      <div className={barScrolls ? 'contents' : TURN_STRIP}>
        <div className="flex min-w-0 shrink-0 items-center gap-2">
          <span
            data-testid="turn-bar-active"
            className={cx(
              'inline-flex max-w-[200px] items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[12.5px] font-bold tracking-tight',
              isLocalTurn
                ? 'bg-accent text-text-on-accent shadow-sm'
                : activePlayerName
                  ? 'border border-accent/65 bg-accent-soft text-text-primary'
                  : 'px-0 font-semibold text-text-muted',
            )}
          >
            {isLocalTurn ? (
              <Play className="h-3 w-3 shrink-0 fill-current" aria-hidden="true" />
            ) : activePlayerName ? (
              <span className="h-2 w-2 shrink-0 rounded-full bg-accent" aria-hidden="true" />
            ) : null}
            <span className="truncate">
              {isLocalTurn
                ? t('TurnBar.yourTurn')
                : activePlayerName
                  ? t('TurnBar.whoseTurn', { name: activePlayerName })
                  : t('TurnBar.noTurn')}
            </span>
          </span>
          {turnNumber !== undefined && (
            <span
              data-testid="turn-number"
              className="shrink-0 text-[10.5px] tabular-nums text-text-muted"
            >
              {t('TurnBar.turnNumber', { number: turnNumber })}
            </span>
          )}
          {gameId != null && !readOnly && (
            <span
              className={cx('shrink-0 text-[10.5px] tabular-nums text-text-muted', !barScrolls && NARROW_BAR_HIDES_CLOCK)}
              title={t('TurnBar.elapsedTitle')}
            >
              {formatElapsed(elapsedSeconds)}
            </span>
          )}
          <SeatSwitcher />
          <TurnControlStatus />
        </div>
        {!readOnly && waitingOn && (
          <span
            data-testid="waiting-on"
            data-waiting-kind={waitingOn.kind}
            data-local={waitingOn.local ? 'true' : 'false'}
            title={`${waitingOnTitleLabel} ${waitingOnDetail}`}
            className={cx(
              'flex h-7 max-w-[240px] items-center gap-1 rounded-ui-sm border px-2',
              barScrolls ? 'min-w-0 shrink-0' : 'min-w-[6rem] shrink',
              'text-[11px] font-medium coarse:h-10 board-motion transition-colors',
              waitingOn.local
                ? 'border-accent/55 bg-accent/15 text-text-primary'
                : 'border-border-subtle bg-bg-elevated text-text-secondary',
            )}
          >
            <span className="truncate">{waitingOnLabel}</span>{' '}
            <span className="truncate text-text-muted">{waitingOnDetail}</span>
          </span>
        )}
      </div>
      <PhaseTrack inScroller={isNarrow} />
      <div className={barScrolls ? 'contents' : DETAILS_STRIP}>
        {landPlays && (
          <span
            data-testid="land-plays"
            data-exhausted={landPlays.max >= 0 && landPlays.used >= landPlays.max ? 'true' : undefined}
            title={
              landPlays.max >= 0
                ? t('TurnBar.landPlaysTitle', { used: landPlays.used, max: landPlays.max })
                : t('TurnBar.landPlaysUnlimitedTitle', { used: landPlays.used })
            }
            className={cx(
              'flex h-7 shrink-0 items-center rounded-ui-sm border px-2 text-[11px] font-medium tabular-nums coarse:h-10',
              'board-motion transition-colors',
              landPlays.max >= 0 && landPlays.used >= landPlays.max
                ? 'border-accent/55 bg-accent/15 text-text-primary'
                : 'border-border-subtle bg-bg-elevated text-text-secondary',
            )}
          >
            {landPlays.max >= 0
              ? t('TurnBar.landPlays', { used: landPlays.used, max: landPlays.max })
              : t('TurnBar.landPlaysUnlimited', { used: landPlays.used })}
          </span>
        )}
        <CommanderStatus />
        <TurnQueueStatus />
        <EffectsStatus />
        <MatchStatus />
        {boardLayout?.canToggleFocus && (
          <button
            type="button"
            data-testid="board-layout-toggle"
            aria-pressed={boardLayout.mode === 'focus'}
            onClick={boardLayout.toggleMode}
            title={boardLayout.mode === 'focus' ? t('TurnBar.switchToGrid') : t('TurnBar.switchToFocus')}
            className={cx(
              'flex h-7 shrink-0 items-center gap-1.5 rounded-ui-sm border border-border-subtle bg-bg-elevated px-2',
              'coarse:h-10 coarse:px-3',
              'board-motion text-[11px] font-medium text-text-secondary hover:border-accent/60 hover:text-text-primary transition-colors',
              GAME_FOCUS_RING,
            )}
          >
            {boardLayout.mode === 'focus' ? (
              <>
                <PanelBottom className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
                <span className={isCompact ? 'sr-only' : undefined}>{t('TurnBar.layoutFocus')}</span>
              </>
            ) : (
              <>
                <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
                <span className={isCompact ? 'sr-only' : undefined}>{t('TurnBar.layoutGrid')}</span>
              </>
            )}
          </button>
        )}
        {!isCompact && (
          <div
            className={cx('ml-auto flex items-center gap-1.5', isCoarsePointer ? 'min-w-0 overflow-x-auto' : 'shrink-0')}
            role="group"
            aria-label={t('TurnBar.stack')}
          >
            <span
              className={cx(
                'flex h-7 shrink-0 items-center gap-1.5 rounded-ui-sm border px-2 text-[11px] font-medium coarse:h-10',
                stack.length > 0
                  ? 'border-accent/55 bg-accent/15 text-text-primary'
                  : 'border-transparent text-text-muted',
              )}
            >
              <Layers className={cx('h-3.5 w-3.5 shrink-0', stack.length > 0 && 'text-accent')} aria-hidden="true" />
              <span className="text-[10.5px] font-semibold uppercase tracking-[0.08em]">
                {t('TurnBar.stack')}
              </span>
              {stack.length === 0 ? (
                <span className="text-[11px] font-normal text-text-muted">{t('TurnBar.stackEmpty')}</span>
              ) : (
                <span className="rounded-full bg-accent px-1.5 text-[10px] font-bold tabular-nums text-bg-base">
                  {stack.length}
                </span>
              )}
            </span>
            {stack.map((item, i) => {
              const isTop = i === stack.length - 1;
              return (
                <button
                  key={item.key}
                  type="button"
                  onMouseEnter={() => setHoveredCard(item.card)}
                  onMouseLeave={() => setHoveredCard(null)}
                  onFocus={() => setHoveredCard(item.card)}
                  onClick={() => showCardInfo(item.card)}
                  title={t('TurnBar.stackItem', {
                    card: item.card.name,
                    name: item.playerName ?? t('GameLog.player.number', { id: item.playerId }),
                  })}
                  className={cx(
                    'flex h-7 shrink-0 max-w-[180px] items-center gap-1.5 rounded-ui-sm border bg-bg-elevated px-2 coarse:h-10',
                    'text-[11.5px] font-medium text-text-primary hover:border-accent board-motion transition-colors',
                    isTop ? 'border-accent/55' : 'border-border-subtle',
                    GAME_FOCUS_RING,
                  )}
                >
                  <span className="max-w-[56px] shrink truncate text-[10.5px] text-text-muted">{item.playerName}</span>
                  <span className="truncate">{item.card.name}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>
      {(!readOnly || isCompact) && (
        <div
          className={cx(
            'flex shrink-0 items-center gap-1.5',
            // Where the bar scrolls sideways, the two turn actions stay pinned in view.
            barScrolls
              && 'sticky right-0 z-10 ml-auto bg-bg-surface py-1 pl-2 shadow-[-8px_0_8px_-4px_rgb(0_0_0/0.35)]',
            // On your turn the bar is tinted; the pinned patch takes the same tint over its opaque surface.
            barScrolls && isLocalTurn
              && '[background-image:linear-gradient(rgb(var(--accent-primary)/0.1),rgb(var(--accent-primary)/0.1))]',
          )}
        >
          {isCompact && (
            <button
              type="button"
              data-testid="mobile-dock-toggle"
              aria-expanded={dockDrawerOpen}
              aria-label={t('TurnBar.toggleDock')}
              title={t('TurnBar.toggleDock')}
              onClick={toggleDockDrawer}
              className={cx(
                'flex h-8 shrink-0 items-center gap-1 rounded-ui-sm border border-border-subtle bg-bg-elevated px-2',
                'coarse:h-10 coarse:min-w-10 coarse:justify-center',
                'text-xs font-medium text-text-secondary hover:border-accent/60 hover:text-text-primary touch-manipulation',
                dockDrawerOpen && 'border-accent bg-accent/15 text-accent-bright',
                GAME_FOCUS_RING,
              )}
            >
              <PanelRightOpen className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
          {!readOnly && (
            <>
              <Button
                size="sm"
                variant="secondary"
                data-testid="next-phase-button"
                onClick={nextPhase.run}
                disabled={!nextPhase.canRun}
                title={
                  !nextPhase.canRun
                    ? t('TurnBar.nextPhaseDisabled')
                    : extraPhaseCount > 0
                      ? t('TurnBar.nextPhaseExtraTitle', { count: extraPhaseCount })
                      : t('TurnBar.nextPhaseTitle')
                }
                aria-keyshortcuts={nextPhaseKeys.keyShortcuts || undefined}
                className="shrink-0 board-motion"
              >
                <StepForward className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className={isMobile ? 'sr-only' : undefined}>{t('TurnBar.nextPhase')}</span>
                {showKeyHints && nextPhaseKeys.shortcut && (
                  <span className={keyHintClass}>{nextPhaseKeys.shortcut}</span>
                )}
              </Button>
              <Button
                size="sm"
                variant="primary"
                data-testid="pass-turn-button"
                onClick={handlePassPress}
                aria-disabled={!canPassTurn || undefined}
                title={passTitle}
                aria-keyshortcuts={passKeys.keyShortcuts || undefined}
                className={cx(
                  'shrink-0 board-motion',
                  'aria-disabled:cursor-not-allowed aria-disabled:opacity-45 aria-disabled:hover:bg-accent',
                )}
              >
                {t('TurnBar.pass')}
                {showKeyHints && passKeys.shortcut && <span className={keyHintClass}>{passKeys.shortcut}</span>}
              </Button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
