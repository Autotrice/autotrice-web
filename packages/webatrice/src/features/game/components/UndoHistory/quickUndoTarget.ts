import type { Enriched } from '@autotrice/data';

export interface QuickUndoTarget {
  /** Record id to send as `to_record_id`; undefined means a plain undo of the latest record. */
  toRecordId?: number;
  /** The spell entry the trailing state-based entries belong to; undefined for a plain undo. */
  spell?: Enriched.ResolveHistoryEntry;
}

// The server labels the record it pushes after its own state-based checks with this text. Other STATE_BASED entries
// exist (a spell that stopped partway because its pick never came, labelled with the card's name) and must not be
// skipped: undoing the spell before one of them would undo an unrelated resolve.
const STATE_BASED_LABEL = 'State-based actions';

function isStateBasedEntry(entry: Enriched.ResolveHistoryEntry): boolean {
  return entry.kind === 'stateBased' && entry.label === STATE_BASED_LABEL;
}

/**
 * What the quick "Undo <card>" actions should send. The server records the deaths a spell caused as separate
 * STATE_BASED entries right after the spell's entry, and a plain undo only reverts the latest one (the creatures
 * come back at 0/0 with the spell still resolved). The entries carry no field tying an SBA to its spell, so
 * adjacency is the rule: when the newest entries are one or more state-based entries labelled "State-based actions"
 * directly after a spell entry, target that spell so both go together. Anything else (an action, combat damage or
 * step in between) is a plain undo.
 */
export function quickUndoTarget(history: readonly Enriched.ResolveHistoryEntry[]): QuickUndoTarget {
  let i = history.length - 1;
  if (i < 0 || !isStateBasedEntry(history[i])) {
    return {};
  }
  while (i >= 0 && isStateBasedEntry(history[i])) {
    i -= 1;
  }
  const spell = i >= 0 ? history[i] : undefined;
  return spell?.kind === 'spell' ? { toRecordId: spell.id, spell } : {};
}
