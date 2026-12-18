import { parseEffectLine, parseEffectLines } from './effectLines';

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
