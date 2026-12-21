import type { Enriched } from '@autotrice/data';

/** One row of the undo history: a resolve record, one of the local player's draws, or a mana action. */
export type UndoRow =
  /**
   * `anchored`: the record was matched to its own resolve line in the log. Without one (state-based record, log
   * trimmed or emptied by a reload) `position` is only an estimate, so nothing logged after it can be counted.
   * `named`: the line it was matched to showed the card's name (a face-down spell's line is unnamed).
   */
  | {
    type: 'resolve'; key: string; position: number; anchored: boolean; named: boolean;
    entry: Enriched.ResolveHistoryEntry;
  }
  | { type: 'draw'; key: string; position: number; count: number; actionable: boolean }
  | { type: 'mana'; key: string; position: number; cardName: string; actionable: boolean };

export interface UndoImpact {
  /** Moves, creations, destroys, attachments and flips logged after the point. */
  moves: number;
  /** Taps and other card attribute changes. */
  taps: number;
  /** Card counter changes. */
  cardCounters: number;
  /** Player counter and life changes. */
  counters: number;
  draws: number;
  mana: number;
}

type Message = Enriched.GameMessage;

const FALLBACK_SIDE_ROWS = 5;

const isResolveKind = (kind: string | undefined) =>
  kind === 'cardResolved' || kind === 'cardPartiallyResolved' || kind === 'combatDamageDealt';

interface ResolveMark { index: number; playerId: number; combat: boolean; cardName: string; used: boolean }

/**
 * Merges the server's resolve history with the local player's draws and mana actions into one chronological
 * list (oldest first). Only the resolve history is server data; draws and mana come from the event log the client
 * already holds, undone ones removed. The log index is the clock: each resolve record is anchored to the newest
 * unused resolve line that names it, and a record with no such line (state-based, trimmed log) sits just before the
 * next newer record. Display only: each row keeps its own undo command.
 */
export function buildUndoTimeline(
  messages: readonly Message[],
  history: readonly Enriched.ResolveHistoryEntry[],
  localPlayerId: number | undefined,
): UndoRow[] {
  const resolveMarks: ResolveMark[] = [];
  const draws: { index: number; count: number }[] = [];
  const mana: { index: number; cardName: string }[] = [];

  messages.forEach((message, index) => {
    const descriptor = message.descriptor;
    if (!descriptor) {
      return;
    }
    switch (descriptor.kind) {
      case 'cardResolved':
      case 'cardPartiallyResolved':
        resolveMarks.push({ index, playerId: message.playerId, combat: false, cardName: descriptor.params.cardName, used: false });
        break;
      case 'combatDamageDealt':
        resolveMarks.push({ index, playerId: message.playerId, combat: true, cardName: '', used: false });
        break;
      case 'resolveUndone': {
        const at = findLastIndex(resolveMarks, (mark) => !mark.combat && mark.cardName === descriptor.params.cardName);
        if (at >= 0) {
          resolveMarks.splice(at, 1);
        }
        break;
      }
      case 'combatDamageUndone': {
        const at = findLastIndex(resolveMarks, (mark) => mark.combat);
        if (at >= 0) {
          resolveMarks.splice(at, 1);
        }
        break;
      }
      case 'cardsDrawn':
        if (message.playerId === localPlayerId && descriptor.params.count > 0) {
          draws.push({ index, count: descriptor.params.count });
        }
        break;
      case 'cardUndoneDraw':
        if (message.playerId === localPlayerId && draws.length > 0) {
          const last = draws[draws.length - 1];
          last.count -= 1;
          if (last.count <= 0) {
            draws.pop();
          }
        }
        break;
      case 'manaAdded':
      case 'costPaid':
        if (message.playerId === localPlayerId) {
          mana.push({ index, cardName: descriptor.params.cardName });
        }
        break;
      case 'manaUndone':
        if (message.playerId === localPlayerId && mana.length > 0) {
          mana.pop();
        }
        break;
      default:
        break;
    }
  });

  // Anchor the records newest first so the newest record claims the newest matching line.
  const anchors: number[] = new Array(history.length);
  const anchored: boolean[] = new Array(history.length);
  const named: boolean[] = new Array(history.length);
  let newerAnchor = messages.length;
  for (let i = history.length - 1; i >= 0; i -= 1) {
    const entry = history[i];
    let anchor: number | undefined;
    named[i] = false;
    if (entry.kind !== 'stateBased') {
      const combat = entry.kind === 'combatDamage';
      // A spell record only claims its own controller's line, named for it or unnamed (cast face down). The newest
      // such line wins, so a face-down "Bears" takes its own unnamed line and never an earlier public "Bears" line
      // (that would show its hidden name); only a named match makes the label public.
      const at = findLastIndex(resolveMarks, (mark) =>
        !mark.used && mark.combat === combat && mark.index < newerAnchor
        && (combat || (mark.playerId === entry.controllerPlayerId
          && (mark.cardName === entry.label || mark.cardName === ''))));
      if (at >= 0) {
        resolveMarks[at].used = true;
        anchor = resolveMarks[at].index;
        named[i] = !combat && resolveMarks[at].cardName !== '';
      }
    }
    anchored[i] = anchor !== undefined;
    anchors[i] = anchor ?? newerAnchor - 0.5;
    newerAnchor = anchors[i];
  }

  const rows: UndoRow[] = history.map((entry, i) => ({
    type: 'resolve', key: `resolve-${entry.id}`, position: anchors[i], anchored: anchored[i], named: named[i],
    entry,
  }));

  const oldest = history.length > 0 ? anchors[0] : -1;
  const sideDraws = history.length > 0 ? draws.filter((d) => d.index >= oldest) : draws.slice(-FALLBACK_SIDE_ROWS);
  const sideMana = history.length > 0 ? mana.filter((m) => m.index >= oldest) : mana.slice(-FALLBACK_SIDE_ROWS);
  sideDraws.forEach((draw) => {
    rows.push({
      type: 'draw', key: `draw-${draw.index}`, position: draw.index, count: draw.count,
      actionable: draw === draws[draws.length - 1],
    });
  });
  sideMana.forEach((action) => {
    rows.push({
      type: 'mana', key: `mana-${action.index}`, position: action.index, cardName: action.cardName,
      actionable: action === mana[mana.length - 1],
    });
  });

  rows.sort((a, b) => a.position - b.position);
  return rows;
}

/**
 * What undoing back to a record leaves alone: the local player's manual-looking lines logged after the record's own resolve line.
 * The log cannot tell a player's action from an effect of a later resolution, so the counts are an upper bound.
 */
export function undoImpact(
  messages: readonly Message[],
  position: number,
  localPlayerId: number | undefined,
): UndoImpact {
  const impact: UndoImpact = { moves: 0, taps: 0, cardCounters: 0, counters: 0, draws: 0, mana: 0 };
  const start = Math.floor(position) + 1;
  for (let i = Math.max(0, start); i < messages.length; i += 1) {
    const descriptor = messages[i].descriptor;
    if (messages[i].playerId !== localPlayerId) {
      continue;
    }
    if (!descriptor || isResolveKind(descriptor.kind)) {
      continue;
    }
    switch (descriptor.kind) {
      case 'cardMoved':
      case 'tokenCreated':
      case 'cardDestroyed':
      case 'cardAttached':
      case 'cardFlipped':
        impact.moves += 1;
        break;
      case 'cardAttrChanged':
      case 'cardAttrChangedBulk':
        impact.taps += 1;
        break;
      case 'cardCounterChanged':
        impact.cardCounters += 1;
        break;
      case 'counterSet':
        impact.counters += 1;
        break;
      case 'cardsDrawn':
        impact.draws += descriptor.params.count;
        break;
      case 'manaAdded':
      case 'costPaid':
        impact.mana += 1;
        break;
      default:
        break;
    }
  }
  return impact;
}

export const impactIsEmpty = (impact: UndoImpact): boolean =>
  Object.values(impact).every((value) => value === 0);

/** The oldest record of the given turn, or undefined when that turn has none. */
export function firstRecordOfTurn(
  history: readonly Enriched.ResolveHistoryEntry[],
  turn: number | undefined,
): Enriched.ResolveHistoryEntry | undefined {
  if (history.length === 0) {
    return undefined;
  }
  const current = turn ?? history[history.length - 1].turn;
  return history.find((entry) => entry.turn === current);
}

/**
 * Whether the row may show the record's label. The server's label for an opponent's spell is the card name even when
 * it was cast face down (morph, disguise, cloak), which its resolve notice hides. Only an opponent spell whose name
 * the log already showed (the record is anchored to a resolve line naming it) is shown by name.
 */
export function labelIsPublic(row: Extract<UndoRow, { type: 'resolve' }>, localPlayerId: number | undefined): boolean {
  return row.entry.kind !== 'spell' || row.entry.controllerPlayerId === localPlayerId || row.named;
}

/** Whether `localPlayerId` may undo every record from `fromId` on (the server refuses the whole range otherwise). */
export function canUndoRange(
  history: readonly Enriched.ResolveHistoryEntry[],
  fromId: number,
  localPlayerId: number | undefined,
  isJudge: boolean,
): boolean {
  if (isJudge) {
    return true;
  }
  return history.every((entry) => entry.id < fromId || entry.controllerPlayerId === localPlayerId);
}

function findLastIndex<T>(items: readonly T[], predicate: (item: T) => boolean): number {
  for (let i = items.length - 1; i >= 0; i -= 1) {
    if (predicate(items[i])) {
      return i;
    }
  }
  return -1;
}
