import { RotateCcw } from 'lucide-react';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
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

type ResolveRow = Extract<UndoRow, { type: 'resolve' }>;

/**
 * Whether the dock offers the History tab: automated card effects on, the game started, and a seated player.
 * These are the conditions the old action-rail popover used.
 */
export function useUndoHistoryAvailable(): boolean {
  const gameId = useGameId();
  const readOnly = useGameReadOnly();
  const { isSpectator } = useLocalIdentity();
  const automate = useAppSelector((state) =>
    gameId != null ? games.Selectors.getGame(state, gameId)?.info.automateCardEffects ?? false : false);
  const started = useAppSelector((state) =>
    gameId != null ? games.Selectors.getGame(state, gameId)?.started ?? false : false);
  return gameId != null && !readOnly && !isSpectator && automate && started;
}

/**
 * Content of the dock's History tab: the server's resolve records oldest first (newest at the bottom, like the
 * log) under turn and phase separators, each with "Rewind to here" behind a confirm that names what stays.
 */
export default function UndoHistory() {
  const gameId = useGameId();
  const available = useUndoHistoryAvailable();
  if (gameId == null || !available) {
    return null;
  }
  return <UndoHistoryList gameId={gameId} />;
}

function UndoHistoryList({ gameId }: { gameId: number }) {
  const { t } = useTranslation();
  const commands = useUndoHistoryCommands(gameId);
  const { localPlayerId, isJudge } = useLocalIdentity();
  const history = useAppSelector((state) => games.Selectors.getResolveHistory(state, gameId));
  const messages = useAppSelector((state) => games.Selectors.getMessages(state, gameId));
  const players = useAppSelector((state) => games.Selectors.getPlayers(state, gameId));
  const turnNumber = useAppSelector((state) => games.Selectors.getTurnNumber(state, gameId));
  // A resolve of mine paused on a prompt: the server refuses to_record_id until it is answered or undone.
  const myResolvePaused = useAppSelector((state) =>
    games.Selectors.getServerPrompt(state, gameId)?.prompt.casterPlayerId === localPlayerId && localPlayerId != null);
  const { run, result, clearResult } = useUndoToPoint(gameId, commands);
  const [pendingTarget, setTarget] = useState<{ id: number; label: string; position: number; anchored: boolean } | null>(null);
  const endRef = useRef<HTMLLIElement | null>(null);

  // The record may leave the history while the confirm is open (undone here or by another player).
  const target = pendingTarget && history.some((entry) => entry.id === pendingTarget.id) ? pendingTarget : null;
  // Draws and mana actions are ordered against resolve records by their log position, so they interleave.
  const rows = useMemo(() => buildUndoTimeline(messages, history, localPlayerId), [messages, history, localPlayerId]);
  const turnStart = firstRecordOfTurn(history, turnNumber);
  const turnStartRow = turnStart
    ? rows.find((row): row is ResolveRow => row.type === 'resolve' && row.entry.id === turnStart.id)
    : undefined;
  const newestId = history.length > 0 ? history[history.length - 1].id : undefined;
  const latestAllowed = newestId != null && canUndoRange(history, newestId, localPlayerId, isJudge);

  useEffect(() => {
    endRef.current?.scrollIntoView?.({ block: 'end' });
  }, [newestId]);

  const ask = (row: ResolveRow) => {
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
  // Undo latest undoes only the newest record the list shows: to_record_id = its id, never a bare undo-latest that
  // would hit whichever record is newest on the server when the command lands. The exception is my own paused
  // resolve: the server refuses to_record_id then, and the bare undo takes the paused resolve back, as before.
  const undoNewest = () => {
    const newest = history[history.length - 1];
    if (newest == null || !canUndoRange(history, newest.id, localPlayerId, isJudge)) {
      return;
    }
    clearResult();
    setTarget(null);
    if (myResolvePaused && newest.controllerPlayerId === localPlayerId) {
      commands?.undoLatest();
    } else {
      run(newest.id);
    }
  };

  // Without an anchor the row's place in the log is a guess, so nothing logged after it can be counted.
  const impact = target?.anchored ? undoImpact(messages, target.position, localPlayerId) : null;
  const rangeCount = target ? history.filter((entry) => entry.id >= target.id).length : 0;
  const turnStartAllowed = turnStart != null && canUndoRange(history, turnStart.id, localPlayerId, isJudge);

  return (
    <div data-testid="undo-history-panel" className="flex min-h-0 flex-1 flex-col gap-1.5 p-2 text-[12px] text-text-primary">
      <div className="flex shrink-0 items-center justify-between gap-2">
        <h2 className="text-[10px] font-semibold uppercase tracking-widest text-text-muted">{t('UndoHistory.title')}</h2>
        <span className="flex items-center gap-1">
          <button
            type="button"
            data-testid="undo-latest"
            className={ROW_BUTTON}
            disabled={newestId == null || !latestAllowed}
            title={newestId != null && !latestAllowed ? t('UndoHistory.notYours') : undefined}
            onClick={undoNewest}
          >
            {t('UndoHistory.undoLatest')}
          </button>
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
            onClick={() => turnStartRow && ask(turnStartRow)}
          >
            <RotateCcw className="h-3 w-3" aria-hidden="true" />
            {t('UndoHistory.undoToTurnStart')}
          </button>
        </span>
      </div>

      {target && (
        <div
          data-testid="undo-history-confirm"
          role="alertdialog"
          className="shrink-0 rounded-ui-sm border border-amber-500/60 bg-amber-500/10 p-2"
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
        <p
          data-testid="undo-history-result"
          role="status"
          className="shrink-0 rounded-ui-sm bg-bg-elevated p-1.5 text-text-secondary"
        >
          {resultText(result, t)}
        </p>
      )}

      {rows.length === 0 ? (
        <p className="text-text-muted">{t('UndoHistory.empty')}</p>
      ) : (
        <ol className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto" data-testid="undo-history-list">
          {rows.map((row, index) => {
            if (row.type !== 'resolve') {
              const side = row.type === 'draw'
                ? { text: t('UndoHistory.draw', { count: row.count }), action: t('UndoHistory.undoDraw'), run: () => commands?.undoDraw() }
                : {
                  text: row.cardName ? t('UndoHistory.mana', { card: row.cardName }) : t('UndoHistory.manaGeneric'),
                  action: t('UndoHistory.undoMana'),
                  run: () => commands?.undoMana(),
                };
              return (
                <li key={row.key} data-testid={`undo-row-${row.type}`} className="flex items-center justify-between gap-2">
                  <span className="min-w-0 truncate" title={side.text}>{side.text}</span>
                  <button type="button" className={ROW_BUTTON} disabled={!row.actionable} onClick={side.run}>
                    {side.action}
                  </button>
                </li>
              );
            }
            const previous = rows.slice(0, index).reverse().find((r): r is ResolveRow => r.type === 'resolve')?.entry;
            const { entry } = row;
            const newTurn = previous?.turn !== entry.turn;
            const newPhase = newTurn || previous?.phase !== entry.phase;
            const phase = phaseText(entry.phase, t);
            const allowed = canUndoRange(history, entry.id, localPlayerId, isJudge);
            const caster = players?.[entry.controllerPlayerId]?.properties.userInfo?.name ?? `#${entry.controllerPlayerId}`;
            return (
              <Fragment key={row.key}>
                {newPhase && (
                  <li
                    role="separator"
                    data-testid={newTurn ? 'undo-turn-separator' : 'undo-phase-separator'}
                    className={cx(
                      'text-[10px] font-semibold uppercase tracking-widest text-text-muted',
                      newTurn ? 'mt-1 border-t border-border-subtle pt-1' : '',
                    )}
                  >
                    {newTurn
                      ? `${t('UndoHistory.turn', { turn: entry.turn })} · ${phase}`
                      : phase}
                  </li>
                )}
                <li data-testid={`undo-row-${entry.id}`} className="flex items-center justify-between gap-2">
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate" title={resolveLabel(row, localPlayerId, t)}>{resolveLabel(row, localPlayerId, t)}</span>
                    <span className="truncate text-[11px] text-text-muted">
                      {t('UndoHistory.rowMeta', {
                        caster,
                        turn: entry.turn,
                        phase,
                      })}
                    </span>
                  </span>
                  <button
                    type="button"
                    data-testid={`undo-to-here-${entry.id}`}
                    className={ROW_BUTTON}
                    disabled={!allowed}
                    title={allowed ? undefined : t('UndoHistory.notYours')}
                    onClick={() => ask(row)}
                  >
                    {t('UndoHistory.rewindToHere')}
                  </button>
                </li>
              </Fragment>
            );
          })}
          <li ref={endRef} aria-hidden="true" className="h-0" />
        </ol>
      )}
    </div>
  );
}

type TFn = ReturnType<typeof useTranslation>['t'];

const phaseText = (phase: number, t: TFn) => phaseLabel(t, phase, 'short');

/** The record's label, or a generic one for an opponent's spell the log never named (it may have been face down). */
function resolveLabel(row: ResolveRow, localPlayerId: number | undefined, t: TFn): string {
  if (row.entry.kind !== 'spell') {
    return kindText(row.entry, t);
  }
  return labelIsPublic(row, localPlayerId) ? row.entry.label : t('UndoHistory.hiddenSpell');
}

function kindText(entry: Enriched.ResolveHistoryEntry, t: TFn): string {
  const kind = entry.kind === 'combatDamage' ? t('UndoHistory.kind.combatDamage') : t('UndoHistory.kind.stateBased');
  return entry.label && entry.label !== kind ? `${kind}: ${entry.label}` : kind;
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
