import { History, RotateCcw } from 'lucide-react';
import { useMemo, useState } from 'react';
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
  labelIsPublic,
  undoImpact,
  type UndoRow,
} from './undoTimeline';
import { useUndoToPoint, type UndoToPointResult } from './useUndoToPoint';

const ROW_BUTTON = cx(
  'flex h-6 shrink-0 items-center gap-1 rounded-ui-sm bg-accent/15 px-2 text-[11px] font-medium text-text-primary',
  // 44px touch targets on tablets and phones.
  'coarse:h-11 coarse:min-w-11 coarse:px-3 coarse:text-[13px]',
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
  const automate = useAppSelector((state) =>
    gameId != null ? games.Selectors.getGame(state, gameId)?.info.automateCardEffects ?? false : false);
  const started = useAppSelector((state) =>
    gameId != null ? games.Selectors.getGame(state, gameId)?.started ?? false : false);
  const historyCount = useAppSelector((state) =>
    gameId != null ? games.Selectors.getResolveHistory(state, gameId).length : 0);

  if (gameId == null || readOnly || isSpectator || !automate || !started || (historyCount === 0 && !open)) {
    return null;
  }
  const label = t(open ? 'UndoHistory.close' : 'UndoHistory.open');
  return (
    <span className="pointer-events-auto relative">
      <button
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
      {open && <UndoHistoryPanel gameId={gameId} />}
    </span>
  );
}

function UndoHistoryPanel({ gameId }: { gameId: number }) {
  const { t } = useTranslation();
  const commands = useUndoHistoryCommands(gameId);
  const { localPlayerId, isJudge } = useLocalIdentity();
  const history = useAppSelector((state) => games.Selectors.getResolveHistory(state, gameId));
  const messages = useAppSelector((state) => games.Selectors.getMessages(state, gameId));
  const turnNumber = useAppSelector((state) => games.Selectors.getTurnNumber(state, gameId));
  // A resolve of mine paused on a prompt: the server refuses to_record_id until it is answered or undone.
  const myResolvePaused = useAppSelector((state) =>
    games.Selectors.getServerPrompt(state, gameId)?.prompt.casterPlayerId === localPlayerId && localPlayerId != null);
  const { run, result, clearResult } = useUndoToPoint(gameId, commands);
  const [pendingTarget, setTarget] = useState<{ id: number; label: string; position: number; anchored: boolean } | null>(null);

  // The record may leave the history while the confirm is open (undone here or by another player).
  const target = pendingTarget && history.some((entry) => entry.id === pendingTarget.id) ? pendingTarget : null;
  const rows = useMemo(() => buildUndoTimeline(messages, history, localPlayerId), [messages, history, localPlayerId]);
  const visibleRows = rows.length > MAX_VISIBLE_ROWS ? rows.slice(rows.length - MAX_VISIBLE_ROWS) : rows;
  const newestId = history.length > 0 ? history[history.length - 1].id : undefined;
  const turnStart = firstRecordOfTurn(history, turnNumber);
  const turnStartRow = turnStart ? rows.find((row) => row.type === 'resolve' && row.entry.id === turnStart.id) : undefined;

  const ask = (row: Extract<UndoRow, { type: 'resolve' }>) => {
    clearResult();
    setTarget({ id: row.entry.id, label: resolveLabel(row, localPlayerId, t), position: row.position, anchored: row.anchored });
  };
  // Re-checked against the history as it is now: records that arrived while the confirm was open are in the range.
  const targetAllowed = target != null && canUndoRange(history, target.id, localPlayerId, isJudge);
  const confirm = () => {
    if (target && targetAllowed) {
      run(target.id);
      setTarget(null);
    }
  };
  // The newest row undoes only its own record: to_record_id = its id, never a bare undo-latest that would hit
  // whichever record is newest on the server when the command lands. The exception is my own paused resolve: the
  // server refuses to_record_id then, and the bare undo takes the paused resolve back, as before.
  const undoNewest = (row: Extract<UndoRow, { type: 'resolve' }>) => {
    if (row.entry.id !== newestId || !canUndoRange(history, row.entry.id, localPlayerId, isJudge)) {
      return;
    }
    clearResult();
    setTarget(null);
    if (myResolvePaused && row.entry.controllerPlayerId === localPlayerId) {
      commands?.undoLatest();
    } else {
      run(row.entry.id);
    }
  };

  // Without an anchor the row's place in the log is a guess, so nothing logged after it can be counted.
  const impact = target?.anchored ? undoImpact(messages, target.position, localPlayerId) : null;
  const rangeCount = target ? history.filter((entry) => entry.id >= target.id).length : 0;
  const turnStartAllowed = turnStart != null && canUndoRange(history, turnStart.id, localPlayerId, isJudge);

  return (
    <div
      role="dialog"
      aria-label={t('UndoHistory.title')}
      data-testid="undo-history-panel"
      className={cx(
        'absolute right-0 top-full z-30 mt-1 flex max-h-[60vh] w-[340px] max-w-[90vw] flex-col gap-1.5 overflow-y-auto',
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

      {target && (
        <div
          data-testid="undo-history-confirm"
          role="alertdialog"
          className="rounded-ui-sm border border-amber-500/60 bg-amber-500/10 p-2"
        >
          <p className="font-medium">{t('UndoHistory.confirmTitle', { count: rangeCount, label: target.label })}</p>
          {impact && (
            <p data-testid="undo-history-impact" className="mt-1 text-text-secondary">
              {impactIsEmpty(impact)
                ? t('UndoHistory.confirmNothingElse')
                : t('UndoHistory.confirmKeeps', { items: impactItems(impact, t).join(', ') })}
            </p>
          )}
          {impact && !impactIsEmpty(impact) && (
            <p className="mt-1 text-[11px] text-text-muted">{t('UndoHistory.confirmKeepsNote')}</p>
          )}
          <div className="mt-1.5 flex gap-1.5 coarse:gap-3">
            <button
              type="button"
              data-testid="undo-history-confirm-yes"
              className={ROW_BUTTON}
              disabled={!targetAllowed}
              title={targetAllowed ? undefined : t('UndoHistory.notYours')}
              onClick={confirm}
            >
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
              <span className="min-w-0 truncate" title={rowText(row, localPlayerId, t)}>{rowText(row, localPlayerId, t)}</span>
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
                      onUndoLatest={() => undoNewest(row)}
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

function rowText(row: UndoRow, localPlayerId: number | undefined, t: TFn): string {
  switch (row.type) {
    case 'resolve':
      return row.entry.kind === 'spell'
        ? t('UndoHistory.resolve', { label: resolveLabel(row, localPlayerId, t) })
        : kindText(row.entry, t);
    case 'draw':
      return t('UndoHistory.draw', { count: row.count });
    case 'mana':
      return row.cardName ? t('UndoHistory.mana', { card: row.cardName }) : t('UndoHistory.manaGeneric');
  }
}

/** The record's label, or a generic one for an opponent's spell the log never named (it may have been face down). */
function resolveLabel(row: Extract<UndoRow, { type: 'resolve' }>, localPlayerId: number | undefined, t: TFn): string {
  if (row.entry.kind !== 'spell') {
    return kindText(row.entry, t);
  }
  return labelIsPublic(row, localPlayerId) ? row.entry.label : t('UndoHistory.hiddenSpell');
}

function kindText(entry: Enriched.ResolveHistoryEntry, t: TFn): string {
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
