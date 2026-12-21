import { History, RotateCcw } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';

import { games, type Enriched } from '@autotrice/data';
import { useAppSelector } from '@app/store';
import { cx, phaseLabel } from '@app/utils';

import { useLocalIdentity } from '../../hooks/useLocalIdentity';
import { useUndoHistoryCommands } from '../ui/GameBoardCell/useUndoHistoryCommands';
import { useGameId } from '../ui/GameIdContext';
import { useGameReadOnly } from '../ui/GameReadOnlyContext';
import { GAME_FOCUS_RING } from '../ui/focusRing';
import {
  MAX_VISIBLE_ROWS,
  buildUndoTimeline,
  canUndoRange,
  firstRecordOfTurn,
  impactIsEmpty,
  undoImpact,
  type UndoRow,
} from './undoTimeline';
import { useUndoToPoint, type UndoToPointResult } from './useUndoToPoint';

const ROW_BUTTON = cx(
  'flex h-6 shrink-0 items-center gap-1 rounded-ui-sm bg-accent/15 px-2 text-[11px] font-medium text-text-primary',
  'hover:bg-accent/25 disabled:cursor-not-allowed disabled:opacity-50 board-motion transition-colors',
  GAME_FOCUS_RING,
);

/**
 * Undo history for games with automated card effects: the server's resolve records, the local player's draws and
 * mana actions in one timeline, with "undo to here" on resolve rows. Lives in the action rail, not in the stack.
 */
export default function UndoHistory() {
  const { t } = useTranslation();
  const gameId = useGameId();
  const readOnly = useGameReadOnly();
  const { isSpectator } = useLocalIdentity();
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const automate = useAppSelector((state) =>
    gameId != null ? games.Selectors.getGame(state, gameId)?.info.automateCardEffects ?? false : false);
  const started = useAppSelector((state) =>
    gameId != null ? games.Selectors.getGame(state, gameId)?.started ?? false : false);
  const historyCount = useAppSelector((state) =>
    gameId != null ? games.Selectors.getResolveHistory(state, gameId).length : 0);

  // The panel is portaled out of the rail, so "outside" is judged against both the button and the panel.
  useEffect(() => {
    if (!open) {
      return undefined;
    }
    const onPointerDown = (event: PointerEvent) => {
      const node = event.target as Node | null;
      if (node && (buttonRef.current?.contains(node) || panelRef.current?.contains(node))) {
        return;
      }
      setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  if (gameId == null || readOnly || isSpectator || !automate || !started || (historyCount === 0 && !open)) {
    return null;
  }
  const label = t(open ? 'UndoHistory.close' : 'UndoHistory.open');
  return (
    <span className="pointer-events-auto relative">
      <button
        ref={buttonRef}
        type="button"
        data-testid="undo-history-toggle"
        aria-expanded={open}
        aria-label={label}
        title={label}
        onClick={() => setOpen((value) => !value)}
        className={cx(
          'flex h-9 w-9 items-center justify-center rounded-ui-md border border-border-subtle bg-bg-surface/95',
          'text-text-secondary shadow-lg hover:text-text-primary coarse:h-10 coarse:w-10',
          GAME_FOCUS_RING,
        )}
      >
        <History className="h-4 w-4" aria-hidden="true" />
      </button>
      {open && createPortal(
        <UndoHistoryPanel gameId={gameId} anchorRef={buttonRef} panelRef={panelRef} />,
        document.body,
      )}
    </span>
  );
}

const PANEL_MARGIN = 8;
const PANEL_GAP = 4;
const PANEL_MIN_ROOM = 240;

/** Fixed position from the toggle's rect: below it when there is room, otherwise above, always inside the viewport. */
function computePanelStyle(anchor: DOMRect): CSSProperties {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const cap = vh * 0.6;
  const roomBelow = vh - anchor.bottom - PANEL_GAP - PANEL_MARGIN;
  const roomAbove = anchor.top - PANEL_GAP - PANEL_MARGIN;
  const openUp = roomBelow < Math.min(cap, PANEL_MIN_ROOM) && roomAbove > roomBelow;
  const right = Math.max(PANEL_MARGIN, vw - anchor.right);
  return openUp
    ? { right, bottom: vh - anchor.top + PANEL_GAP, maxHeight: Math.max(0, Math.min(cap, roomAbove)) }
    : { right, top: anchor.bottom + PANEL_GAP, maxHeight: Math.max(0, Math.min(cap, roomBelow)) };
}

function useAnchoredStyle(anchorRef: RefObject<HTMLElement | null>): CSSProperties | undefined {
  const [style, setStyle] = useState<CSSProperties>();
  const update = useCallback(() => {
    const anchor = anchorRef.current;
    if (anchor) {
      setStyle(computePanelStyle(anchor.getBoundingClientRect()));
    }
  }, [anchorRef]);
  useLayoutEffect(() => {
    update();
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
    };
  }, [update]);
  return style;
}

function UndoHistoryPanel({ gameId, anchorRef, panelRef }: {
  gameId: number;
  anchorRef: RefObject<HTMLElement | null>;
  panelRef: RefObject<HTMLDivElement | null>;
}) {
  const { t } = useTranslation();
  const style = useAnchoredStyle(anchorRef);
  const commands = useUndoHistoryCommands(gameId);
  const { localPlayerId, isJudge } = useLocalIdentity();
  const history = useAppSelector((state) => games.Selectors.getResolveHistory(state, gameId));
  const messages = useAppSelector((state) => games.Selectors.getMessages(state, gameId));
  const turnNumber = useAppSelector((state) => games.Selectors.getTurnNumber(state, gameId));
  const { run, result, clearResult } = useUndoToPoint(gameId, commands);
  const [pendingTarget, setTarget] = useState<{ id: number; label: string; position: number } | null>(null);

  // The record may leave the history while the confirm is open (undone here or by another player).
  const target = pendingTarget && history.some((entry) => entry.id === pendingTarget.id) ? pendingTarget : null;
  const rows = useMemo(() => buildUndoTimeline(messages, history, localPlayerId), [messages, history, localPlayerId]);
  const visibleRows = rows.length > MAX_VISIBLE_ROWS ? rows.slice(rows.length - MAX_VISIBLE_ROWS) : rows;
  const newestId = history.length > 0 ? history[history.length - 1].id : undefined;
  const turnStart = firstRecordOfTurn(history, turnNumber);
  const turnStartRow = turnStart ? rows.find((row) => row.type === 'resolve' && row.entry.id === turnStart.id) : undefined;

  const ask = (row: Extract<UndoRow, { type: 'resolve' }>) => {
    clearResult();
    setTarget({ id: row.entry.id, label: row.entry.label, position: row.position });
  };
  const confirm = () => {
    if (target) {
      run(target.id);
      setTarget(null);
    }
  };

  const impact = target ? undoImpact(messages, target.position, localPlayerId) : null;
  const rangeCount = target ? history.filter((entry) => entry.id >= target.id).length : 0;
  const turnStartAllowed = turnStart != null && canUndoRange(history, turnStart.id, localPlayerId, isJudge);

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-label={t('UndoHistory.title')}
      data-testid="undo-history-panel"
      style={style}
      className={cx(
        'pointer-events-auto fixed z-[1200] flex max-h-[60vh] w-[340px] max-w-[90vw] flex-col gap-1.5 overflow-y-auto',
        'rounded-ui-md border border-border-subtle bg-bg-surface/95 p-2 text-[12px] text-text-primary shadow-lg',
        'backdrop-blur-sm',
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold">{t('UndoHistory.title')}</span>
        <button
          type="button"
          data-testid="undo-to-turn-start"
          className={ROW_BUTTON}
          disabled={turnStart == null || !turnStartAllowed}
          title={
            turnStart == null
              ? t('UndoHistory.noTurnRecord')
              : !turnStartAllowed ? t('UndoHistory.notYours') : undefined
          }
          onClick={() => turnStartRow?.type === 'resolve' && ask(turnStartRow)}
        >
          <RotateCcw className="h-3 w-3" aria-hidden="true" />
          {t('UndoHistory.undoToTurnStart')}
        </button>
      </div>

      {target && impact && (
        <div
          data-testid="undo-history-confirm"
          role="alertdialog"
          className="rounded-ui-sm border border-amber-500/60 bg-amber-500/10 p-2"
        >
          <p className="font-medium">{t('UndoHistory.confirmTitle', { count: rangeCount, label: target.label })}</p>
          <p className="mt-1 text-text-secondary">
            {impactIsEmpty(impact)
              ? t('UndoHistory.confirmNothingElse')
              : t('UndoHistory.confirmKeeps', { items: impactItems(impact, t).join(', ') })}
          </p>
          {!impactIsEmpty(impact) && <p className="mt-1 text-[11px] text-text-muted">{t('UndoHistory.confirmKeepsNote')}</p>}
          <div className="mt-1.5 flex gap-1.5">
            <button type="button" data-testid="undo-history-confirm-yes" className={ROW_BUTTON} onClick={confirm}>
              {t('UndoHistory.confirm')}
            </button>
            <button type="button" className={ROW_BUTTON} onClick={() => setTarget(null)}>
              {t('UndoHistory.cancel')}
            </button>
          </div>
        </div>
      )}

      {result && (
        <p data-testid="undo-history-result" role="status" className="rounded-ui-sm bg-bg-elevated p-1.5 text-text-secondary">
          {resultText(result, t)}
        </p>
      )}

      {visibleRows.length === 0 ? (
        <p className="text-text-muted">{t('UndoHistory.empty')}</p>
      ) : (
        <ol className="flex flex-col gap-1" data-testid="undo-history-list">
          {[...visibleRows].reverse().map((row) => (
            <li key={row.key} data-testid={`undo-row-${row.type}`} className="flex items-center justify-between gap-2">
              <span className="min-w-0 truncate" title={rowText(row, t)}>{rowText(row, t)}</span>
              <span className="flex shrink-0 items-center gap-1">
                {row.type === 'resolve' && (
                  <>
                    <span className="text-[11px] text-text-muted">
                      {resolveWhen(row, t)}
                    </span>
                    <ResolveActions
                      row={row}
                      isNewest={row.entry.id === newestId}
                      allowed={canUndoRange(history, row.entry.id, localPlayerId, isJudge)}
                      onUndoToHere={() => ask(row)}
                      onUndoLatest={() => commands?.undoLatest()}
                    />
                  </>
                )}
                {row.type === 'draw' && (
                  <button
                    type="button"
                    className={ROW_BUTTON}
                    disabled={!row.actionable}
                    onClick={() => commands?.undoDraw()}
                  >
                    {t('UndoHistory.undoDraw')}
                  </button>
                )}
                {row.type === 'mana' && (
                  <button
                    type="button"
                    className={ROW_BUTTON}
                    disabled={!row.actionable}
                    onClick={() => commands?.undoMana()}
                  >
                    {t('UndoHistory.undoMana')}
                  </button>
                )}
              </span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function ResolveActions({ row, isNewest, allowed, onUndoToHere, onUndoLatest }: {
  row: Extract<UndoRow, { type: 'resolve' }>;
  isNewest: boolean;
  allowed: boolean;
  onUndoToHere: () => void;
  onUndoLatest: () => void;
}) {
  const { t } = useTranslation();
  const notYours = allowed ? undefined : t('UndoHistory.notYours');
  return isNewest ? (
    <button type="button" data-testid="undo-latest" className={ROW_BUTTON} disabled={!allowed} title={notYours} onClick={onUndoLatest}>
      {t('UndoHistory.undoLatest')}
    </button>
  ) : (
    <button
      type="button"
      data-testid={`undo-to-here-${row.entry.id}`}
      className={ROW_BUTTON}
      disabled={!allowed}
      title={notYours}
      onClick={onUndoToHere}
    >
      {t('UndoHistory.undoToHere')}
    </button>
  );
}

type TFn = ReturnType<typeof useTranslation>['t'];

function rowText(row: UndoRow, t: TFn): string {
  switch (row.type) {
    case 'resolve':
      return row.entry.kind === 'spell'
        ? t('UndoHistory.resolve', { label: row.entry.label })
        : kindText(row.entry, t);
    case 'draw':
      return t('UndoHistory.draw', { count: row.count });
    case 'mana':
      return row.cardName ? t('UndoHistory.mana', { card: row.cardName }) : t('UndoHistory.manaGeneric');
  }
}

function kindText(entry: Enriched.ResolveHistoryEntry, t: TFn): string {
  if (entry.kind === 'spell') {
    return entry.label;
  }
  const kind = entry.kind === 'combatDamage' ? t('UndoHistory.kind.combatDamage') : t('UndoHistory.kind.stateBased');
  return entry.label && entry.label !== kind ? `${kind}: ${entry.label}` : kind;
}

function resolveWhen(row: Extract<UndoRow, { type: 'resolve' }>, t: TFn): string {
  return `${t('UndoHistory.turn', { turn: row.entry.turn })} · ${phaseLabel(t, row.entry.phase, 'short')}`;
}

function impactItems(impact: ReturnType<typeof undoImpact>, t: TFn): string[] {
  const items: [number, string][] = [
    [impact.moves, t('UndoHistory.keep.moves', { count: impact.moves })],
    [impact.taps, t('UndoHistory.keep.taps', { count: impact.taps })],
    [impact.cardCounters, t('UndoHistory.keep.cardCounters', { count: impact.cardCounters })],
    [impact.counters, t('UndoHistory.keep.counters', { count: impact.counters })],
    [impact.draws, t('UndoHistory.keep.draws', { count: impact.draws })],
    [impact.mana, t('UndoHistory.keep.mana', { count: impact.mana })],
  ];
  return items.filter(([count]) => count > 0).map(([, text]) => text);
}

function resultText(result: UndoToPointResult, t: TFn): string {
  switch (result.status) {
    case 'done':
      return t('UndoHistory.result.done', { count: result.undone });
    case 'refused':
      return t('UndoHistory.result.refused');
    case 'failed':
      return t('UndoHistory.result.failed', { undone: result.undone, total: result.total });
    case 'partial':
      return result.blockedBy
        ? t('UndoHistory.result.partial', {
          undone: result.undone, total: result.total, card: result.blockedBy, reason: result.reason,
        })
        : t('UndoHistory.result.partialGeneric', { undone: result.undone, total: result.total, reason: result.reason });
  }
}
