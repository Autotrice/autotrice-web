import { ChevronRight, RotateCcw } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { games, type Enriched } from '@autotrice/data';
import { useAppSelector } from '@app/store';
import { cx, phaseLabel } from '@app/utils';

import { useLocalIdentity } from '../../hooks/useLocalIdentity';
import { useUndoHistoryCommands } from '../ui/GameBoardCell/useUndoHistoryCommands';
import { useGameId } from '../ui/GameIdContext';
import { useGameActionsLocked } from '../ui/GameReadOnlyContext';
import { GAME_FOCUS_RING } from '../ui/focusRing';
import {
  entryCardName,
  groupHistory,
  nextEntryId,
  rewindButtonLabel,
  rewindRange,
  type HistoryNode,
  type PhaseGroup,
  type TurnGroup,
} from './historyGroups';
import UndoRowShell from './UndoRowShell';
import { useUndoToPoint, type UndoToPointResult } from './useUndoToPoint';

const ACTION_BUTTON = cx(
  'flex h-7 shrink-0 items-center gap-1 rounded-ui-sm border border-border-strong px-3 text-[12px] font-medium coarse:h-10',
  'text-text-primary hover:bg-bg-elevated disabled:cursor-not-allowed disabled:opacity-50 board-motion transition-colors',
  GAME_FOCUS_RING,
);

const HEADER_BUTTON = cx(
  'flex min-w-0 flex-1 items-center gap-1.5 rounded-ui-sm px-2 py-1 text-left hover:bg-bg-elevated',
  GAME_FOCUS_RING,
);

type TFn = ReturnType<typeof useTranslation>['t'];

/**
 * Whether the dock offers the History tab: automated card effects on, the game started, and a seated player.
 * These are the conditions the old action-rail popover used.
 */
export function useUndoHistoryAvailable(): boolean {
  const gameId = useGameId();
  const readOnly = useGameActionsLocked();
  const { isSpectator } = useLocalIdentity();
  const automate = useAppSelector((state) =>
    gameId != null ? games.Selectors.getGame(state, gameId)?.info.automateCardEffects ?? false : false);
  const started = useAppSelector((state) =>
    gameId != null ? games.Selectors.getGame(state, gameId)?.started ?? false : false);
  return gameId != null && !readOnly && !isSpectator && automate && started;
}

/**
 * Content of the dock's History tab: the server's history grouped as turn, phase or step, entries and trigger
 * groups (oldest first, newest at the bottom). Any row picks a rewind point and highlights everything after it;
 * the footer button sends the rewind, or asks the other players whose actions it would undo.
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
  const players = useAppSelector((state) => games.Selectors.getPlayers(state, gameId));
  const { run, result, clearResult } = useUndoToPoint(gameId, commands);
  // `targetId` is the record sent as to_record_id (it and everything after it is undone); `anchorId` is the row
  // clicked, which stays done when `keep` is set (entry and trigger-group rows rewind to just after themselves).
  const [picked, setPicked] = useState<{ targetId: number; anchorId: number; keep: boolean; self: boolean } | null>(null);
  const [turnOpen, setTurnOpen] = useState<Record<string, boolean>>({});
  const [phaseOpen, setPhaseOpen] = useState<Record<string, boolean>>({});
  const [groupOpen, setGroupOpen] = useState<Record<string, boolean>>({});
  const endRef = useRef<HTMLDivElement | null>(null);

  const turns = useMemo(() => groupHistory(history), [history]);
  // The record may leave the history while it is picked (undone here or by another player).
  const selectedId = picked != null && history.some((entry) => entry.id === picked.targetId) ? picked.targetId : null;
  const undoThis = selectedId != null && picked?.self === true;
  const keep = selectedId != null && picked?.keep === true;
  const anchorEntry = picked != null ? history.find((entry) => entry.id === picked.anchorId) : undefined;
  const nextOf = (id: number) => nextEntryId(history, id);
  const range = useMemo(() => rewindRange(history, selectedId), [history, selectedId]);
  const rangeIds = useMemo(() => new Set(range.map((entry) => entry.id)), [range]);
  const newestId = history.length > 0 ? history[history.length - 1].id : undefined;
  const latestTurn = turns.length > 0 ? turns[turns.length - 1].key : undefined;

  const nameOf = (playerId: number) => players?.[playerId]?.properties.userInfo?.name ?? `#${playerId}`;
  const buttonLabel = rewindButtonLabel(range, localPlayerId, nameOf, {
    rewind: t('UndoHistory.rewind'),
    ask: (names) => t('UndoHistory.askRewind', { names: names.join(', ') }),
  }, isJudge);
  const selectedEntry = selectedId != null ? (anchorEntry ?? range[0]) : undefined;
  const undoCount = range.filter((entry) => !entry.isStep).length;

  useEffect(() => {
    endRef.current?.scrollIntoView?.({ block: 'end' });
  }, [newestId]);

  const pick = (targetId: number, anchorId: number = targetId, keepAnchor = false, self = false) => {
    clearResult();
    setPicked({ targetId, anchorId, keep: keepAnchor, self });
  };
  const send = () => {
    if (selectedId != null) {
      run(selectedId);
      setPicked(null);
    }
  };

  return (
    <div data-testid="undo-history-panel" className="flex min-h-0 flex-1 flex-col text-[12px] text-text-primary">
      <p className="shrink-0 px-3 py-2 text-text-secondary">{t('UndoHistory.hint')}</p>

      {result && (
        <p
          data-testid="undo-history-result"
          role="status"
          className="mx-2 mb-1.5 shrink-0 rounded-ui-sm bg-bg-elevated p-1.5 text-text-secondary"
        >
          {resultText(result, t)}
        </p>
      )}

      {turns.length === 0 ? (
        <p className="px-3 text-text-muted">{t('UndoHistory.empty')}</p>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto" data-testid="undo-history-list">
          {turns.map((turn) => {
            const open = turnOpen[turn.key] ?? turn.key === latestTurn;
            return (
              <section key={turn.key} data-testid={`undo-turn-${turn.turn}`} data-open={open ? 'true' : 'false'}>
                <TurnHeader
                  turn={turn}
                  open={open}
                  current={turn.key === latestTurn}
                  inRange={rangeIds.has(turn.firstId)}
                  activeName={turn.activePlayerId >= 0 ? nameOf(turn.activePlayerId) : undefined}
                  isMe={turn.activePlayerId === localPlayerId}
                  onToggle={() => setTurnOpen((prev) => ({ ...prev, [turn.key]: !open }))}
                  onPick={() => pick(turn.firstId)}
                  t={t}
                />
                {open && turn.phases.map((phase) => (
                  <PhaseSection
                    key={phase.key}
                    phase={phase}
                    open={phaseOpen[phase.key] ?? true}
                    rangeIds={rangeIds}
                    groupOpen={groupOpen}
                    nameOf={nameOf}
                    onToggle={() => setPhaseOpen((prev) => ({ ...prev, [phase.key]: !(prev[phase.key] ?? true) }))}
                    onToggleGroup={(key) => setGroupOpen((prev) => ({ ...prev, [key]: !prev[key] }))}
                    nextOf={nextOf}
                    onPick={pick}
                    t={t}
                  />
                ))}
              </section>
            );
          })}
          <div ref={endRef} aria-hidden="true" className="h-0" />
        </div>
      )}

      <div className="flex shrink-0 items-center gap-2 border-t border-border-subtle px-3 py-2.5">
        <span data-testid="undo-history-note" className="min-w-0 flex-1 text-text-secondary">
          {selectedEntry
            ? t(keep ? 'UndoHistory.noteKeep' : 'UndoHistory.note', { label: pickedLabel(selectedEntry, t), count: undoCount })
            : t('UndoHistory.nothingSelected')}
        </span>
        <button
          type="button"
          data-testid="undo-rewind"
          className={ACTION_BUTTON}
          disabled={selectedId == null}
          onClick={send}
        >
          <RotateCcw className="h-3 w-3" aria-hidden="true" />
          {undoThis && buttonLabel === t('UndoHistory.rewind') ? t('UndoHistory.undoThisButton') : buttonLabel}
        </button>
      </div>
    </div>
  );
}

interface TurnHeaderProps {
  turn: TurnGroup;
  open: boolean;
  current: boolean;
  inRange: boolean;
  activeName: string | undefined;
  isMe: boolean;
  onToggle: () => void;
  onPick: () => void;
  t: TFn;
}

function TurnHeader({ turn, open, current, inRange, activeName, isMe, onToggle, onPick, t }: TurnHeaderProps) {
  return (
    <div
      data-in-range={inRange ? 'true' : undefined}
      className={cx(
        'flex items-center gap-1 border-t border-border-subtle bg-bg-sunken px-1 py-1 font-medium',
        inRange && 'bg-warning/15 ring-1 ring-inset ring-warning',
      )}
    >
      <ToggleChevron open={open} label={open ? t('UndoHistory.collapse') : t('UndoHistory.expand')} onToggle={onToggle} />
      <button type="button" data-testid={`undo-turn-pick-${turn.turn}`} className={HEADER_BUTTON} onClick={onPick}>
        <span>{t('UndoHistory.turn', { turn: turn.turn })}</span>
        {activeName && <PlayerBadge name={activeName} highlight={isMe} />}
        {activeName && <span className="font-normal text-text-secondary">{activeName}</span>}
        <span className="ml-auto text-[11px] font-normal text-text-secondary">
          {current
            ? t('UndoHistory.turnCurrent')
            : t('UndoHistory.turnSummary', { phases: turn.phases.length, actions: turn.actionCount })}
        </span>
      </button>
    </div>
  );
}

interface PhaseSectionProps {
  phase: PhaseGroup;
  open: boolean;
  rangeIds: ReadonlySet<number>;
  groupOpen: Record<string, boolean>;
  nameOf: (playerId: number) => string;
  onToggle: () => void;
  onToggleGroup: (key: string) => void;
  nextOf: (id: number) => number | undefined;
  onPick: (targetId: number, anchorId?: number, keep?: boolean, self?: boolean) => void;
  t: TFn;
}

function PhaseSection({
  phase, open, rangeIds, groupOpen, nameOf, onToggle, onToggleGroup, nextOf, onPick, t,
}: PhaseSectionProps) {
  const inRange = rangeIds.has(phase.firstId);
  const groups = phase.nodes.filter((node) => node.type === 'group').length;
  const auto = phase.step != null;
  return (
    <div data-testid={phase.step ? `undo-step-${phase.step.id}` : `undo-phase-${phase.firstId}`}>
      <div
        data-in-range={inRange ? 'true' : undefined}
        className={cx(
          'flex items-center gap-1 pl-3 pr-2 text-[12px] text-text-secondary',
          inRange && 'bg-warning/15 ring-1 ring-inset ring-warning text-text-primary',
        )}
      >
        <ToggleChevron
          open={open}
          label={open ? t('UndoHistory.collapse') : t('UndoHistory.expand')}
          onToggle={onToggle}
          disabled={phase.nodes.length === 0}
        />
        <button
          type="button"
          data-testid={`undo-phase-pick-${phase.firstId}`}
          className={HEADER_BUTTON}
          onClick={() => onPick(phase.firstId)}
        >
          <span>{phaseText(phase.phase, t)}</span>
          {auto && (
            <span className="ml-auto text-[11px]">
              {groups > 0 ? t('UndoHistory.autoGroups', { count: groups }) : t('UndoHistory.auto')}
            </span>
          )}
        </button>
      </div>
      {open && (
        <ul className="flex flex-col gap-0.5 py-0.5 pl-8 pr-2">
          {phase.nodes.map((node) => (
            <NodeRow
              key={node.key}
              node={node}
              rangeIds={rangeIds}
              open={groupOpen[node.key] ?? false}
              nameOf={nameOf}
              onToggle={() => onToggleGroup(node.key)}
              nextOf={nextOf}
              onPick={onPick}
              t={t}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

interface NodeRowProps {
  node: HistoryNode;
  rangeIds: ReadonlySet<number>;
  open: boolean;
  nameOf: (playerId: number) => string;
  onToggle: () => void;
  nextOf: (id: number) => number | undefined;
  onPick: (targetId: number, anchorId?: number, keep?: boolean, self?: boolean) => void;
  t: TFn;
}

function NodeRow({ node, rangeIds, open, nameOf, onToggle, nextOf, onPick, t }: NodeRowProps) {
  if (node.type === 'entry') {
    return <EntryRow entry={node.entry} inRange={rangeIds.has(node.entry.id)} nameOf={nameOf} nextOf={nextOf} onPick={onPick} t={t} />;
  }
  const [first] = node.entries;
  const label = t('UndoHistory.triggers', { count: node.entries.length, label: entryLabel(first, t) });
  const inRange = rangeIds.has(first.id);
  // One name stands for the whole group: the opponent's only when they resolved all of it.
  const actorId = node.entries.every((entry) => resolverOf(entry) === resolverOf(first)) ? resolverOf(first) : first.controllerPlayerId;
  const last = node.entries[node.entries.length - 1];
  const after = nextOf(last.id);
  return (
    <>
      <UndoRowShell
        testId={`undo-row-${first.id}`}
        kind={entryCardName(first) ? 'card' : 'other'}
        cardName={entryCardName(first)}
        providerId={first.cardProviderId}
        actor={actorId >= 0 ? nameOf(actorId) : undefined}
        disabled={false}
        inRange={inRange}
        rangeLabel={t('UndoHistory.willUndo')}
      >
        <button
          type="button"
          data-testid={`undo-group-${node.groupId}`}
          className={cx('flex min-w-0 flex-1 items-center text-left', GAME_FOCUS_RING)}
          title={after == null ? t('UndoHistory.undoThis') : t('UndoHistory.keepsThis')}
          onClick={() => (after != null ? onPick(after, first.id, true) : onPick(first.id, first.id, false, true))}
        >
          <span className="truncate font-medium" title={label}>{label}</span>
        </button>
        <ToggleChevron open={open} label={open ? t('UndoHistory.collapse') : t('UndoHistory.expand')} onToggle={onToggle} />
      </UndoRowShell>
      {open && node.entries.map((entry) => (
        <li key={entry.id} className="list-none pl-4">
          <ul>
            <EntryRow entry={entry} inRange={rangeIds.has(entry.id)} nameOf={nameOf} nextOf={nextOf} onPick={onPick} t={t} />
          </ul>
        </li>
      ))}
    </>
  );
}

function EntryRow({ entry, inRange, nameOf, nextOf, onPick, t }: {
  entry: Enriched.ResolveHistoryEntry;
  inRange: boolean;
  nameOf: (playerId: number) => string;
  nextOf: (id: number) => number | undefined;
  onPick: (targetId: number, anchorId?: number, keep?: boolean, self?: boolean) => void;
  t: TFn;
}) {
  const after = nextOf(entry.id);
  const label = entryLabel(entry, t);
  const actorId = resolverOf(entry);
  const actor = actorId >= 0 ? nameOf(actorId) : undefined;
  return (
    <UndoRowShell
      testId={`undo-row-${entry.id}`}
      kind={entryCardName(entry) ? 'card' : 'other'}
      cardName={entryCardName(entry)}
      providerId={entry.cardProviderId}
      actor={actor}
      disabled={false}
      inRange={inRange}
      rangeLabel={t('UndoHistory.willUndo')}
    >
      <button
        type="button"
        data-testid={`undo-pick-${entry.id}`}
        aria-pressed={inRange}
        className={cx('flex min-w-0 flex-1 items-center gap-2 text-left', GAME_FOCUS_RING)}
        title={after == null ? t('UndoHistory.undoThis') : t('UndoHistory.keepsThis')}
        onClick={() => (after != null ? onPick(after, entry.id, true) : onPick(entry.id, entry.id, false, true))}
      >
        <span className="min-w-0 flex-1 truncate font-medium" title={label}>{label}</span>
        <span className="shrink-0 text-[11px] text-text-secondary">{actor ?? t('UndoHistory.system')}</span>
      </button>
    </UndoRowShell>
  );
}

function ToggleChevron({ open, label, onToggle, disabled }: {
  open: boolean;
  label: string;
  onToggle: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-expanded={open}
      disabled={disabled}
      className={cx(
        'flex h-5 w-5 shrink-0 items-center justify-center rounded-ui-sm hover:bg-bg-elevated coarse:h-10 coarse:w-10',
        GAME_FOCUS_RING,
      )}
      onClick={onToggle}
    >
      <ChevronRight className={cx('h-3.5 w-3.5 board-motion transition-transform', open && 'rotate-90')} aria-hidden="true" />
    </button>
  );
}

function PlayerBadge({ name, highlight }: { name: string; highlight: boolean }) {
  return (
    <span
      aria-hidden="true"
      title={name}
      className={cx(
        'flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold uppercase',
        highlight ? 'bg-accent text-on-accent' : 'bg-bg-elevated text-text-primary',
      )}
    >
      {name.replace(/^#/, '').charAt(0)}
    </span>
  );
}

/** Who the entry names: the opponent who resolved it, else its controller (who still has to agree to an undo). */
const resolverOf = (entry: Enriched.ResolveHistoryEntry) => entry.resolvedByPlayerId ?? entry.controllerPlayerId;

const phaseText = (phase: number, t: TFn) => phaseLabel(t, phase, 'short');

function entryLabel(entry: Enriched.ResolveHistoryEntry, t: TFn): string {
  switch (entry.kind) {
    case 'spell':
    case 'step':
      return entry.label;
    case 'action':
      return entry.label || t('UndoHistory.kind.action');
    default: {
      const kind = entry.kind === 'combatDamage' ? t('UndoHistory.kind.combatDamage') : t('UndoHistory.kind.stateBased');
      return entry.label && entry.label !== kind ? `${kind}: ${entry.label}` : kind;
    }
  }
}

/** What the footer note calls the picked row: the step's phase name, or the entry's label. */
function pickedLabel(entry: Enriched.ResolveHistoryEntry, t: TFn): string {
  return entry.isStep ? phaseText(entry.phase, t) : entryLabel(entry, t);
}

function resultText(result: UndoToPointResult, t: TFn): string {
  switch (result.status) {
    case 'done':
      return t('UndoHistory.result.done', { count: result.undone });
    case 'refused':
      return t('UndoHistory.result.refused');
    case 'busy':
      return t('UndoHistory.result.busy');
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
