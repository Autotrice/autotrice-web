import type { Enriched } from '@autotrice/data';

import { entryCardName, groupHistory, rewindApprovers, rewindButtonLabel, rewindRange } from './historyGroups';

let nextId = 1;
const entry = (over: Partial<Enriched.ResolveHistoryEntry> = {}): Enriched.ResolveHistoryEntry => ({
  id: nextId++,
  label: 'Bolt',
  kind: 'spell',
  controllerPlayerId: 1,
  turn: 3,
  phase: 4,
  activePlayerId: 1,
  groupId: 0,
  groupSize: 1,
  isStep: false,
  ...over,
});
const step = (over: Partial<Enriched.ResolveHistoryEntry> = {}) =>
  entry({ kind: 'step', isStep: true, controllerPlayerId: -1, label: 'Step', ...over });

beforeEach(() => {
  nextId = 1;
});

describe('groupHistory', () => {
  it('returns nothing for an empty history', () => {
    expect(groupHistory([])).toEqual([]);
  });

  it('splits turns, then phases, keeping the active player and entry order', () => {
    const history = [
      entry({ turn: 4, phase: 2, activePlayerId: 2 }),
      entry({ turn: 5, phase: 2, activePlayerId: 1 }),
      entry({ turn: 5, phase: 4, activePlayerId: 1 }),
      entry({ turn: 5, phase: 4, activePlayerId: 1 }),
    ];
    const turns = groupHistory(history);
    expect(turns.map((t) => [t.turn, t.activePlayerId, t.phases.map((p) => p.phase), t.actionCount])).toEqual([
      [4, 2, [2], 1],
      [5, 1, [2, 4], 3],
    ]);
    expect(turns[1].phases[1].nodes.map((n) => n.type === 'entry' && n.entry.id)).toEqual([3, 4]);
    expect(turns[1].firstId).toBe(2);
  });

  it('starts a phase at every step entry and keeps the step out of the entry rows', () => {
    const history = [step({ phase: 1 }), entry({ phase: 1 }), step({ phase: 2 }), step({ phase: 3 }), entry({ phase: 3 })];
    const [turn] = groupHistory(history);
    expect(turn.phases.map((p) => [p.phase, p.step?.id ?? null, p.nodes.length, p.firstId])).toEqual([
      [1, 1, 1, 1],
      [2, 3, 0, 3],
      [3, 4, 1, 4],
    ]);
    expect(turn.actionCount).toBe(2);
  });

  it('puts an entry after a step in the step phase, and a new phase number opens a headerless phase', () => {
    const [turn] = groupHistory([step({ phase: 1 }), entry({ phase: 1 }), entry({ phase: 4 })]);
    expect(turn.phases.map((p) => [p.phase, p.step != null])).toEqual([[1, true], [4, false]]);
  });

  it('folds consecutive entries with the same non-zero group id into one group', () => {
    const history = [
      entry({ label: 'Soul Warden', groupId: 9, groupSize: 3 }),
      entry({ label: 'Soul Warden', groupId: 9, groupSize: 3 }),
      entry({ label: 'Soul Warden', groupId: 9, groupSize: 3 }),
      entry({ label: 'Forest' }),
    ];
    const nodes = groupHistory(history)[0].phases[0].nodes;
    expect(nodes.map((n) => n.type)).toEqual(['group', 'entry']);
    const group = nodes[0];
    expect(group.type === 'group' && group.entries.map((e) => e.id)).toEqual([1, 2, 3]);
  });

  it('leaves group id 0, a lone group member and separated groups as plain entries or separate groups', () => {
    const nodes = groupHistory([
      entry({ groupId: 0 }),
      entry({ groupId: 0 }),
      entry({ groupId: 5, groupSize: 1 }),
      entry({ groupId: 6, groupSize: 2 }),
      entry({ groupId: 6, groupSize: 2 }),
      entry({ groupId: 5, groupSize: 2 }),
    ])[0].phases[0].nodes;
    expect(nodes.map((n) => n.type)).toEqual(['entry', 'entry', 'entry', 'group', 'entry']);
  });

  it('never folds a group across a phase boundary', () => {
    const nodes = groupHistory([
      entry({ groupId: 7, groupSize: 2, phase: 1 }),
      entry({ groupId: 7, groupSize: 2, phase: 2 }),
    ]);
    expect(nodes[0].phases.map((p) => p.nodes.map((n) => n.type))).toEqual([['entry'], ['entry']]);
  });
});

describe('rewindRange', () => {
  const history = () => [entry(), entry(), entry()];

  it('is everything from the picked entry on', () => {
    expect(rewindRange(history(), 2).map((e) => e.id)).toEqual([2, 3]);
  });

  it('is empty with no pick or an unknown id', () => {
    expect(rewindRange(history(), null)).toEqual([]);
    expect(rewindRange(history(), 99)).toEqual([]);
  });
});

describe('rewindApprovers and rewindButtonLabel', () => {
  const names: Record<number, string> = { 1: 'Alice', 2: 'Bob', 3: 'Cy' };
  const nameOf = (id: number) => names[id];
  const labels = { rewind: 'Rewind', ask: (n: string[]) => `Ask ${n.join(' and ')} to rewind` };
  const label = (range: Enriched.ResolveHistoryEntry[]) => rewindButtonLabel(range, 1, nameOf, labels);

  it('says Rewind when every actor is the local player', () => {
    expect(label([entry(), entry()])).toBe('Rewind');
  });

  it('says Rewind when the other entries are system (actor -1)', () => {
    expect(label([entry(), step(), entry({ controllerPlayerId: -1 })])).toBe('Rewind');
  });

  it('always says Rewind for a judge, even with another player\'s entries in range', () => {
    expect(rewindButtonLabel([entry(), entry({ controllerPlayerId: 2 })], 1, nameOf, labels, true)).toBe('Rewind');
  });

  it('asks the other player whose entry is in the range', () => {
    expect(label([entry(), entry({ controllerPlayerId: 2 })])).toBe('Ask Bob to rewind');
  });

  it('names each other player once, in id order', () => {
    const range = [entry({ controllerPlayerId: 3 }), entry({ controllerPlayerId: 2 }), entry({ controllerPlayerId: 3 })];
    expect(rewindApprovers(range, 1)).toEqual([2, 3]);
    expect(label(range)).toBe('Ask Bob and Cy to rewind');
  });

  it('counts actor 0 as a real player, and only the range matters', () => {
    expect(rewindApprovers([entry({ controllerPlayerId: 0 })], 1)).toEqual([0]);
    const all = [entry({ controllerPlayerId: 2 }), entry(), entry()];
    expect(label(rewindRange(all, all[1].id))).toBe('Rewind');
  });

  it('treats a spectator-less undefined local player as asking everyone', () => {
    expect(rewindApprovers([entry()], undefined)).toEqual([1]);
  });
});

describe('entryCardName', () => {
  it('prefers the server\'s cardName over the label', () => {
    expect(entryCardName(entry({ kind: 'action', label: 'Cast Something', cardName: 'Lightning Bolt' }))).toBe('Lightning Bolt');
  });

  it('falls back to parsing the label when the field is absent', () => {
    expect(entryCardName(entry({ kind: 'action', label: 'Tap Forest' }))).toBe('Forest');
    expect(entryCardName(entry({ kind: 'spell', label: 'Bolt' }))).toBe('Bolt');
  });

  it('names no card for a hidden or multi-card entry', () => {
    expect(entryCardName(entry({ kind: 'action', label: 'Play a card' }))).toBeUndefined();
    expect(entryCardName(entry({ kind: 'action', label: 'Move 3 cards to hand' }))).toBeUndefined();
  });
});
