import { memo, useMemo, useRef } from 'react';
import { Maximize2, Minimize2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { usePreference } from '@app/hooks';

import { cx } from '@app/utils';

import { BoardCell } from '../../../hooks/useGameBoardLayout';
import PlayerBoard from '../PlayerBoard/PlayerBoard';
import type { PlayerBoardCommands } from '../PlayerBoard/playerBoard.types';
import { useBoardLayoutControls } from '../BoardLayoutContext';
import { GAME_FOCUS_RING } from '../focusRing';
import { useGameActionsLocked } from '../GameReadOnlyContext';
import { useSharedStackActive } from '../SharedStack/SharedStackContext';
import { cardScaleVars, SeatCardScaleProvider } from '../CardScaleContext';
import { useGameSay } from './useGameSay';
import { useOpenDeckInEditor } from './useOpenDeckInEditor';
import { usePlayerCardCommands } from './usePlayerCardCommands';
import { usePlayerCounterCommands } from './usePlayerCounterCommands';
import { usePlayerSeatViewModel } from './usePlayerSeatViewModel';
import { usePlayerTargetCommands } from './usePlayerTargetCommands';
import { useSeatCardScale } from './useSeatCardScale';
import { usePlayerZoneCommands } from './usePlayerZoneCommands';
import { TOUCH_HIT_40 } from '../touchHit';

import './GameBoardCell.css';

const noop = () => {};
const READ_ONLY_COMMANDS: PlayerBoardCommands = {
  zone: {
    move: noop,
    moveCards: noop,
    draw: noop,
    undoDraw: noop,
    mulligan: noop,
    shuffleLibrary: noop,
    reveal: noop,
    lendLibrary: noop,
    setAlwaysRevealTopCard: noop,
    setAlwaysLookAtTopCard: noop,
  },
  card: {
    setTapped: noop,
    untapAll: noop,
    resolve: noop,
    undoResolve: noop,
    flip: noop,
    setDoesntUntap: noop,
    setPhasedOut: noop,
    setAnnotation: noop,
    setPT: noop,
    setDamage: noop,
    clone: noop,
    createToken: async () => {},
  },
  counter: { increment: noop, set: noop, setCardCounters: noop, flipCoin: noop },
  target: { attach: noop, unattach: noop, createArrow: noop, deleteArrow: noop, playAndCreateArrow: noop, clearOwnArrows: noop },
};

export interface GameBoardCellProps {
  cell: BoardCell;
  /** Total seated player count. Used to decide whether opponent
   *  hand card backs render rotated 180° — flipped for 2 / 4+
   *  player layouts (opponent conceptually "across the table"),
   *  normal for 3-player (opponents on the sides, flipping looks
   *  off). */
  totalPlayers: number;
  /** On mobile single-board focus view, hides non-selected seats while keeping them mounted. */
  mobileHidden?: boolean;
  /** On mobile single-board focus view, places the visible seat in the single full-size slot. */
  mobileSingle?: boolean;
}

function GameBoardCell({ cell, totalPlayers, mobileHidden = false, mobileSingle = false }: GameBoardCellProps) {
  const { t } = useTranslation();
  const readOnly = useGameActionsLocked();
  const boardLayout = useBoardLayoutControls();
  const model = usePlayerSeatViewModel(cell, totalPlayers);
  const zone = usePlayerZoneCommands(cell.playerId);
  const card = usePlayerCardCommands(cell.playerId, cell.isLocal);
  const counter = usePlayerCounterCommands(cell.playerId);
  const target = usePlayerTargetCommands(cell.playerId);
  const onOpenDeckInEditor = useOpenDeckInEditor(cell.playerId, cell.isLocal);
  const onSay = useGameSay(cell.isLocal);
  const cellRef = useRef<HTMLDivElement>(null);
  const horizontalHand = usePreference('horizontalHand');
  const sharedStack = useSharedStackActive();
  const verticalHand = cell.showHand && !horizontalHand;
  const scale = useSeatCardScale(
    cellRef,
    model.zones.battlefield.cards,
    cell.playerId,
    verticalHand,
    !sharedStack,
    cell.showHand,
  );
  const style = useMemo(
    () => ({
      gridColumn: mobileSingle
        ? 1
        : (cell.colSpan && cell.colSpan > 1 ? `${cell.col + 1} / span ${cell.colSpan}` : cell.col + 1),
      gridRow: mobileSingle ? 1 : cell.row + 1,
      ...cardScaleVars(scale),
    }),
    [cell.col, cell.colSpan, cell.row, mobileSingle, scale],
  );
  const canSpotlight = boardLayout?.mode === 'focus' && cell.row === 0;
  const isSpotlighted = canSpotlight && boardLayout.spotlightPlayerId === cell.playerId;

  const commands = useMemo(
    () => (readOnly ? READ_ONLY_COMMANDS : zone && card && counter && target ? { zone, card, counter, target } : undefined),
    [readOnly, zone, card, counter, target],
  );

  return (
    <div
      ref={cellRef}
      className={cx('game__board-cell', {
        'game__board-cell--mirrored': cell.mirrored && !mobileSingle,
        'game__board-cell--mobile-hidden': mobileHidden,
        'game__board-cell--spotlight': isSpotlighted,
      })}
      data-card-scale={scale}
      data-spotlight={isSpotlighted || undefined}
      style={style}
    >
      {canSpotlight && (
        <button
          type="button"
          data-testid={`spotlight-seat-${cell.playerId}`}
          aria-pressed={isSpotlighted}
          aria-label={isSpotlighted
            ? t('GameBoardCell.exitSpotlight', { name: model.seat.displayName })
            : t('GameBoardCell.spotlight', { name: model.seat.displayName })}
          title={isSpotlighted
            ? t('GameBoardCell.exitSpotlight', { name: model.seat.displayName })
            : t('GameBoardCell.spotlight', { name: model.seat.displayName })}
          onClick={() => boardLayout.toggleSpotlight(cell.playerId)}
          className={cx(
            'game__board-cell-spotlight rounded-md border px-1.5 py-1 text-[10px] font-semibold',
            'board-motion backdrop-blur-sm transition-colors',
            TOUCH_HIT_40,
            isSpotlighted
              ? 'border-accent bg-accent/25 text-accent-bright'
              : 'border-border-subtle/80 bg-bg-surface/85 text-text-secondary hover:border-accent/60 hover:text-text-primary',
            GAME_FOCUS_RING,
          )}
        >
          {isSpotlighted
            ? <Minimize2 className="h-3 w-3" aria-hidden="true" />
            : <Maximize2 className="h-3 w-3" aria-hidden="true" />}
        </button>
      )}
      {commands && (
        <SeatCardScaleProvider scale={scale}>
          <PlayerBoard model={model} commands={commands} onOpenDeckInEditor={onOpenDeckInEditor} onSay={onSay} />
        </SeatCardScaleProvider>
      )}
    </div>
  );
}

export default memo(GameBoardCell);
