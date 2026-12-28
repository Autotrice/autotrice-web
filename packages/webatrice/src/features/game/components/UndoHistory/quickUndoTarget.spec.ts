import type { Enriched } from '@autotrice/data';

import { quickUndoTarget } from './quickUndoTarget';

const entry = (
  id: number,
  kind: Enriched.ResolveHistoryEntry['kind'],
  cardName?: string,
  label?: string,
): Enriched.ResolveHistoryEntry => ({
  id, label: label ?? (kind === 'stateBased' ? 'State-based actions' : kind), kind, controllerPlayerId: 1, turn: 5,
  phase: 4, activePlayerId: 1, groupId: 0, groupSize: 1, isStep: kind === 'step',
  ...(cardName ? { cardName } : {}),
});

describe('quickUndoTarget', () => {
  it('targets the spell when a state-based entry directly follows it', () => {
    const spell = entry(2, 'spell', 'Test Purge');
    expect(quickUndoTarget([entry(1, 'action'), spell, entry(3, 'stateBased')])).toEqual({ toRecordId: 2, spell });
  });

  it('targets the spell when several state-based entries follow it', () => {
    const spell = entry(2, 'spell', 'Test Purge');
    expect(quickUndoTarget([spell, entry(3, 'stateBased'), entry(4, 'stateBased')])).toEqual({ toRecordId: 2, spell });
  });

  it('is a plain undo when the newest entry is not state-based', () => {
    expect(quickUndoTarget([entry(1, 'spell'), entry(2, 'spell')])).toEqual({});
    expect(quickUndoTarget([])).toEqual({});
  });

  it('is a plain undo when the state-based entries follow an action, combat damage, step or nothing', () => {
    expect(quickUndoTarget([entry(1, 'spell'), entry(2, 'action'), entry(3, 'stateBased')])).toEqual({});
    expect(quickUndoTarget([entry(1, 'spell'), entry(2, 'combatDamage'), entry(3, 'stateBased')])).toEqual({});
    expect(quickUndoTarget([entry(1, 'spell'), entry(2, 'step'), entry(3, 'stateBased')])).toEqual({});
    expect(quickUndoTarget([entry(3, 'stateBased')])).toEqual({});
  });

  it('is a plain undo when a state-based entry is a spell that stopped partway, not state-based actions', () => {
    // A spell whose pick timed out is recorded as STATE_BASED but labelled with the card's name; undoing the spell
    // before it would undo an unrelated resolve.
    expect(quickUndoTarget([
      entry(1, 'spell', 'Test Purge'), entry(2, 'stateBased', 'Stopped Spell', 'Stopped Spell'),
    ])).toEqual({});
    expect(quickUndoTarget([
      entry(1, 'spell', 'Test Purge'), entry(2, 'stateBased'), entry(3, 'stateBased', 'Stopped Spell', 'Stopped Spell'),
    ])).toEqual({});
  });
});
