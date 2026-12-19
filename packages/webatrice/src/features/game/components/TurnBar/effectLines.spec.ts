import { groupEffectLines, parseEffectLine, parseEffectLines } from './effectLines';

describe('parseEffectLine', () => {
  it('splits a line into the source and its description', () => {
    expect(parseEffectLine('Giant Growth: Test Bear gets +3/+3.')).toEqual({
      source: 'Giant Growth',
      description: 'Test Bear gets +3/+3.',
      emblem: false,
    });
  });

  it('splits only at the first ": ", so later colons stay in the description', () => {
    expect(parseEffectLine('A: B: C')).toEqual({ source: 'A', description: 'B: C', emblem: false });
  });

  it.each([
    ['Emblem — Elspeth, Sun\'s Champion: Creatures you control get +2/+2.'],
    ['Emblem: Creatures you control get +2/+2.'],
    ['emblem: lowercase still counts.'],
  ])('marks an emblem source: %s', (line) => {
    expect(parseEffectLine(line).emblem).toBe(true);
  });

  it('does not mark a regular card as an emblem', () => {
    expect(parseEffectLine('Giant Growth: Test Bear gets +3/+3.').emblem).toBe(false);
  });

  it('keeps a colon-less line whole as the source', () => {
    expect(parseEffectLine('Fog Bank')).toEqual({ source: 'Fog Bank', description: '', emblem: false });
  });

  it('parses an empty description', () => {
    expect(parseEffectLine('Giant Growth: ')).toEqual({ source: 'Giant Growth', description: '', emblem: false });
  });

  it('does not split on a colon without a following space', () => {
    expect(parseEffectLine('Emblem:Elspeth')).toEqual({ source: 'Emblem:Elspeth', description: '', emblem: true });
  });
});

describe('parseEffectLines', () => {
  it('keeps every line in order', () => {
    const lines = ['B: two.', 'A: one.', 'no separator'];
    expect(parseEffectLines(lines)).toEqual(lines.map(parseEffectLine));
    expect(parseEffectLines(lines).map((line) => line.source)).toEqual(['B', 'A', 'no separator']);
  });
});

describe('parseEffectLine duration', () => {
  it.each([
    ['Giant Growth: Test Bear gets +3/+3 until end of turn.', 'endOfTurn'],
    ['Giant Growth: Test Bear gets +3/+3 until your next turn.', 'nextTurn'],
    ['Giant Growth: Test Bear gets +3/+3 until the end of your next turn.', 'nextTurn'],
    ['Giant Growth: Test Bear gets +3/+3 until end of combat.', 'endOfCombat'],
  ])('reads the duration of %s', (line, duration) => {
    expect(parseEffectLine(line).duration).toBe(duration);
  });

  it.each([
    ['UNTIL END OF TURN', 'endOfTurn'],
    ['Until Your Next Turn', 'nextTurn'],
    ['UNTIL THE END OF YOUR NEXT TURN', 'nextTurn'],
    ['Until End Of Combat', 'endOfCombat'],
  ])('reads "%s" case-insensitively', (phrase, duration) => {
    expect(parseEffectLine(`Giant Growth: Test Bear gets +3/+3 ${phrase}.`).duration).toBe(duration);
  });

  it('reads "until the end of your next turn" as next turn, not end of turn', () => {
    expect(parseEffectLine('Giant Growth: Test Bear gets +3/+3 until the end of your next turn.').duration)
      .toBe('nextTurn');
  });

  it.each([
    'Giant Growth: Test Bear gets +3/+3.',
    'Giant Growth: for as long as you control Test Bear, it gets +3/+3.',
    'Fog Bank',
  ])('leaves "%s" without a duration', (line) => {
    expect(parseEffectLine(line).duration).toBeUndefined();
  });
});

describe('groupEffectLines', () => {
  it('returns no groups for no lines', () => {
    expect(groupEffectLines([])).toEqual([]);
  });

  it('merges every line of one source into a single group', () => {
    const groups = groupEffectLines(parseEffectLines(['Giant Growth: one.', 'Giant Growth: two.']));
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ source: 'Giant Growth', emblem: false });
    expect(groups[0].lines.map((line) => line.description)).toEqual(['one.', 'two.']);
  });

  it('keeps different sources apart and in first-appearance order', () => {
    const groups = groupEffectLines(parseEffectLines(['B: two.', 'A: one.', 'B: again.']));
    expect(groups.map((group) => group.source)).toEqual(['B', 'A']);
    expect(groups[0].lines.map((line) => line.description)).toEqual(['two.', 'again.']);
  });

  it('puts an emblem group before a card group listed first', () => {
    const groups = groupEffectLines(parseEffectLines([
      'Giant Growth: Test Bear gets +3/+3.',
      'Emblem — Elspeth: Creatures you control get +2/+2.',
      'Giant Growth: Test Bear gets +1/+1.',
    ]));
    expect(groups.map((group) => [group.source, group.emblem])).toEqual([
      ['Emblem — Elspeth', true],
      ['Giant Growth', false],
    ]);
  });

  it('keeps every description text unchanged', () => {
    const groups = groupEffectLines(parseEffectLines(['A: one: two.', 'B: three.', 'A: four.']));
    expect(groups.flatMap((group) => group.lines.map((line) => line.description)))
      .toEqual(['one: two.', 'four.', 'three.']);
  });
});
