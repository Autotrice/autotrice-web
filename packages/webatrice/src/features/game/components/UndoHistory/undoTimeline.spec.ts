import type { Enriched, LogDescriptor } from '@autotrice/data';

import { buildUndoTimeline, canUndoRange, firstRecordOfTurn, impactIsEmpty, undoImpact } from './undoTimeline';

const actor = { id: 1, name: 'Alice' };
let clock = 0;
const msg = (descriptor: LogDescriptor, playerId = 1): Enriched.GameMessage => ({
  playerId, message: descriptor.kind, descriptor, timeReceived: clock += 1, kind: 'event',
});
const resolved = (cardName: string) => msg({ kind: 'cardResolved', params: { actor, cardName } });
const drew = (count = 1, playerId = 1) => msg({ kind: 'cardsDrawn', params: { actor, count } }, playerId);
const manaAdded = (cardName: string) => msg({ kind: 'manaAdded', params: { actor, cardName, count: 1, reason: '' } });
const moved = () => msg({
  kind: 'cardMoved',
  params: {
    actor, sourceOwner: actor, targetOwner: actor, cardName: 'Forest', startZone: 'hand', targetZone: 'table',
    position: 0, targetPosition: 0, sourceCount: 1, targetCount: 1, faceDown: false,
  },
});
const entry = (id: number, label: string, controllerPlayerId = 1, turn = 3): Enriched.ResolveHistoryEntry => ({
  id, label, kind: 'spell', controllerPlayerId, turn, phase: 4,
});

describe('buildUndoTimeline', () => {
  it('merges resolves, draws and mana in log order', () => {
    const messages = [resolved('Bolt'), drew(), manaAdded('Forest'), resolved('Opt'), drew(2)];
    const rows = buildUndoTimeline(messages, [entry(1, 'Bolt'), entry(2, 'Opt')], 1);
    expect(rows.map((row) => row.type)).toEqual(['resolve', 'draw', 'mana', 'resolve', 'draw']);
  });

  it('marks only the newest draw and the newest mana action as undoable', () => {
    const messages = [resolved('Bolt'), drew(), manaAdded('Forest'), drew(), manaAdded('Island')];
    const rows = buildUndoTimeline(messages, [entry(1, 'Bolt')], 1);
    const draws = rows.filter((row) => row.type === 'draw');
    const mana = rows.filter((row) => row.type === 'mana');
    expect(draws.map((row) => row.type === 'draw' && row.actionable)).toEqual([false, true]);
    expect(mana.map((row) => row.type === 'mana' && row.actionable)).toEqual([false, true]);
  });

  it('drops undone draws and mana, and other players\' draws', () => {
    const messages = [
      resolved('Bolt'),
      drew(),
      msg({ kind: 'cardUndoneDraw', params: { actor, cardName: 'Island' } }),
      manaAdded('Forest'),
      msg({ kind: 'manaUndone', params: { actor, cardName: 'Forest' } }),
      drew(1, 2),
    ];
    const rows = buildUndoTimeline(messages, [entry(1, 'Bolt')], 1);
    expect(rows.map((row) => row.type)).toEqual(['resolve']);
  });

  it('keeps unmatched (state-based) records in order before the next newer one', () => {
    const messages = [resolved('Bolt'), drew(), resolved('Opt')];
    const sba: Enriched.ResolveHistoryEntry = { ...entry(2, 'Legend rule'), kind: 'stateBased' };
    const rows = buildUndoTimeline(messages, [entry(1, 'Bolt'), sba, entry(3, 'Opt')], 1);
    expect(rows.map((row) => (row.type === 'resolve' ? row.entry.id : row.type))).toEqual([1, 'draw', 2, 3]);
  });

  it('shows the history alone when the log has nothing else', () => {
    const rows = buildUndoTimeline([], [entry(1, 'Bolt'), entry(2, 'Opt')], 1);
    expect(rows.map((row) => (row.type === 'resolve' ? row.entry.id : 0))).toEqual([1, 2]);
  });
});

describe('undoImpact', () => {
  it('counts what is logged after the record, not the resolve lines', () => {
    const messages = [moved(), resolved('Bolt'), moved(), drew(2), manaAdded('Forest'), resolved('Opt'), moved()];
    const rows = buildUndoTimeline(messages, [entry(1, 'Bolt'), entry(2, 'Opt')], 1);
    const bolt = rows[0];
    expect(undoImpact(messages, bolt.position, 1)).toEqual({
      moves: 2, taps: 0, cardCounters: 0, counters: 0, draws: 2, mana: 1,
    });
  });

  it('ignores other players\' draws and moves', () => {
    const messages = [resolved('Bolt'), drew(2, 2), msg({
      kind: 'cardMoved',
      params: {
        actor, sourceOwner: actor, targetOwner: actor, cardName: 'Forest', startZone: 'hand', targetZone: 'table',
        position: 0, targetPosition: 0, sourceCount: 1, targetCount: 1, faceDown: false,
      },
    }, 2)];
    expect(impactIsEmpty(undoImpact(messages, 0, 1))).toBe(true);
  });

  it('keeps every record in the timeline so the turn start is always found', () => {
    const history = Array.from({ length: 50 }, (_, i) => entry(i + 1, `S${i}`));
    expect(buildUndoTimeline([], history, 1)).toHaveLength(50);
  });

  it('reports an empty impact when nothing follows', () => {
    const messages = [resolved('Bolt')];
    expect(impactIsEmpty(undoImpact(messages, 0, 1))).toBe(true);
  });
});

describe('turn start and permission', () => {
  const history = [entry(1, 'A', 1, 2), entry(2, 'B', 2, 3), entry(3, 'C', 1, 3)];

  it('picks the oldest record of the current turn', () => {
    expect(firstRecordOfTurn(history, 3)?.id).toBe(2);
    expect(firstRecordOfTurn(history, undefined)?.id).toBe(2);
    expect(firstRecordOfTurn(history, 9)).toBeUndefined();
    expect(firstRecordOfTurn([], 3)).toBeUndefined();
  });

  it('refuses a range holding an opponent record unless judge', () => {
    expect(canUndoRange(history, 1, 1, false)).toBe(false);
    expect(canUndoRange(history, 3, 1, false)).toBe(true);
    expect(canUndoRange(history, 1, 1, true)).toBe(true);
  });
});
