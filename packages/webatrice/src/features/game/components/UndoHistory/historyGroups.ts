import type { Enriched } from '@autotrice/data';

type Entry = Enriched.ResolveHistoryEntry;

/** One row of a phase: a single entry, or several triggers one event fired together (same non-zero group id). */
export type HistoryNode =
  | { type: 'entry'; key: string; entry: Entry }
  | { type: 'group'; key: string; groupId: number; entries: Entry[] };

/** A phase of a turn. `step` is the server's step entry (an "auto" header and a rewind point of its own). */
export interface PhaseGroup {
  key: string;
  phase: number;
  step?: Entry;
  nodes: HistoryNode[];
  /** The oldest entry of the phase (the step entry when there is one): where a click on the header rewinds to. */
  firstId: number;
}

export interface TurnGroup {
  key: string;
  turn: number;
  activePlayerId: number;
  phases: PhaseGroup[];
  firstId: number;
  /** Entries other than step entries. */
  actionCount: number;
}

/**
 * Groups the server's history (oldest first) as turn, then phase/step, then entries, then trigger groups.
 * A new turn starts when the turn number changes; a new phase when the phase changes or at a step entry. Only
 * consecutive entries sharing a non-zero group id fold into one group, and a group needs at least two entries.
 */
export function groupHistory(history: readonly Entry[]): TurnGroup[] {
  const turns: TurnGroup[] = [];
  for (const entry of history) {
    let turn = turns[turns.length - 1];
    if (!turn || turn.turn !== entry.turn) {
      turn = {
        key: `turn-${entry.turn}`,
        turn: entry.turn,
        activePlayerId: entry.activePlayerId,
        phases: [],
        firstId: entry.id,
        actionCount: 0,
      };
      turns.push(turn);
    }
    let phase = turn.phases[turn.phases.length - 1];
    if (!phase || entry.isStep || phase.phase !== entry.phase) {
      phase = {
        key: `${turn.key}-phase-${entry.id}`,
        phase: entry.phase,
        step: entry.isStep ? entry : undefined,
        nodes: [],
        firstId: entry.id,
      };
      turn.phases.push(phase);
    }
    if (entry.isStep) {
      continue;
    }
    turn.actionCount += 1;
    const last = phase.nodes[phase.nodes.length - 1];
    if (entry.groupId !== 0 && last?.type === 'group' && last.groupId === entry.groupId) {
      last.entries.push(entry);
    } else if (entry.groupId !== 0 && last?.type === 'entry' && last.entry.groupId === entry.groupId) {
      phase.nodes[phase.nodes.length - 1] = {
        type: 'group',
        key: `group-${last.entry.id}`,
        groupId: entry.groupId,
        entries: [last.entry, entry],
      };
    } else {
      phase.nodes.push({ type: 'entry', key: `entry-${entry.id}`, entry });
    }
  }
  return turns;
}

/** Everything from the entry `fromId` on, oldest first: what a rewind to that point would undo. */
export function rewindRange(history: readonly Entry[], fromId: number | null): Entry[] {
  const at = fromId == null ? -1 : history.findIndex((entry) => entry.id === fromId);
  return at < 0 ? [] : history.slice(at);
}

/** The id of the entry right after `id` in chronological order, or undefined for the newest (or an unknown) entry. */
export function nextEntryId(history: readonly Entry[], id: number): number | undefined {
  const at = history.findIndex((entry) => entry.id === id);
  return at >= 0 ? history[at + 1]?.id : undefined;
}

/** The other real players who own entries in the range (actor >= 0 and not the local player), in id order. */
export function rewindApprovers(range: readonly Entry[], localPlayerId: number | undefined): number[] {
  const ids = new Set<number>();
  for (const entry of range) {
    if (entry.controllerPlayerId >= 0 && entry.controllerPlayerId !== localPlayerId) {
      ids.add(entry.controllerPlayerId);
    }
  }
  return [...ids].sort((a, b) => a - b);
}

export interface RewindLabels {
  rewind: string;
  /** Button text for asking these players, e.g. "Ask Bob to rewind". */
  ask: (names: string[]) => string;
}

/** "Ask <name> to rewind" when the range holds another real player's entries, otherwise "Rewind". Judges always rewind directly. */
export function rewindButtonLabel(
  range: readonly Entry[],
  localPlayerId: number | undefined,
  nameOf: (playerId: number) => string,
  labels: RewindLabels,
  isJudge = false,
): string {
  if (isJudge) {
    return labels.rewind;
  }
  const approvers = rewindApprovers(range, localPlayerId);
  return approvers.length > 0 ? labels.ask(approvers.map(nameOf)) : labels.rewind;
}

const PLACEHOLDER = /^(a card|\d+ cards)$/;
const ACTION_CARD_LABELS = [
  /^(?:Cast|Play|Tap|Untap|Change) (.+)$/,
  /^Move (.+) to (?:the battlefield|the graveyard|exile|hand|the library|the stack|\S+)$/,
];

/**
 * The card an entry names, for its row art: the server's `cardName` when it sent one. Older servers send none, so
 * fall back to the label: a spell's label is the card name, and
 * an action's label is "Cast X", "Play X", "Tap X", "Untap X", "Change X" or "Move X to <zone>". Hidden or
 * multi-card labels ("a card", "3 cards") and every other kind name no single card.
 */
export function entryCardName(entry: Entry): string | undefined {
  if (entry.cardName) {
    return entry.cardName;
  }
  if (entry.kind === 'spell') {
    return entry.label || undefined;
  }
  if (entry.kind !== 'action') {
    return undefined;
  }
  for (const pattern of ACTION_CARD_LABELS) {
    const name = pattern.exec(entry.label)?.[1];
    if (name) {
      return PLACEHOLDER.test(name) ? undefined : name;
    }
  }
  return undefined;
}
