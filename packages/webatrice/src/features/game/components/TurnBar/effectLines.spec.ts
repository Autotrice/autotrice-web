import { create } from '@bufbuild/protobuf';
import {
  EffectStaticInfoSchema,
  EffectStaticInfo_DutyWhen,
  EffectStaticInfo_Kind,
} from '@autotrice/sockatrice/generated';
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
    expect(parseEffectLines(lines)).toEqual(lines.map((line) => parseEffectLine(line)));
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

  it('keeps an emblem and a non-emblem with the same source text in separate groups', () => {
    const groups = groupEffectLines(parseEffectLines(
      ['Test: card effect.', 'Test: emblem effect.'],
      [
        create(EffectStaticInfoSchema, { kind: EffectStaticInfo_Kind.STATIC, sourceCardName: 'Test' }),
        create(EffectStaticInfoSchema, { kind: EffectStaticInfo_Kind.EMBLEM, sourceCardName: 'Test' }),
      ],
    ));
    expect(groups.map((group) => [group.emblem, group.source, group.lines[0].description])).toEqual([
      [true, 'Test', 'emblem effect.'],
      [false, 'Test', 'card effect.'],
    ]);
  });
});

describe('parseEffectLine with EffectStaticInfo', () => {
  it('uses sourceCardName to split card names containing ": "', () => {
    const detail = create(EffectStaticInfoSchema, {
      kind: EffectStaticInfo_Kind.STATIC,
      sourceCardName: 'Circle of Protection: Red',
    });
    expect(parseEffectLine('Circle of Protection: Red: Prevent the next 1 damage.', detail)).toEqual({
      source: 'Circle of Protection: Red',
      description: 'Prevent the next 1 damage.',
      emblem: false,
      kind: 'static',
    });
  });

  it('uses kind to classify emblems authoritatively instead of prefix matching', () => {
    const nonEmblem = create(EffectStaticInfoSchema, {
      kind: EffectStaticInfo_Kind.STATIC,
      sourceCardName: 'Emblem Maker',
    });
    expect(parseEffectLine('Emblem Maker: Creatures get +1/+1.', nonEmblem)).toMatchObject({
      source: 'Emblem Maker',
      emblem: false,
      kind: 'static',
    });

    const emblem = create(EffectStaticInfoSchema, {
      kind: EffectStaticInfo_Kind.EMBLEM,
      sourceCardName: 'Elspeth',
    });
    expect(parseEffectLine('Elspeth: Creatures you control get +2/+2.', emblem)).toMatchObject({
      source: 'Elspeth',
      emblem: true,
      kind: 'emblem',
    });
  });

  it('keeps line source text and exposes sourceCardName as lookupName when they differ', () => {
    const detail = create(EffectStaticInfoSchema, {
      kind: EffectStaticInfo_Kind.COMBAT_FOG,
      sourceCardName: 'Fog',
    });
    expect(parseEffectLine('Combat fog: Prevent all combat damage.', detail)).toEqual({
      source: 'Combat fog',
      description: 'Prevent all combat damage.',
      emblem: false,
      kind: 'combatFog',
      lookupName: 'Fog',
    });
  });

  it('groups lines that share the same lookupName even if their line prefixes differ', () => {
    const groups = groupEffectLines(parseEffectLines(
      ['Fog: Prevent all combat damage.', 'Combat fog: Creatures deal no combat damage.'],
      [
        create(EffectStaticInfoSchema, { kind: EffectStaticInfo_Kind.COMBAT_FOG, sourceCardName: 'Fog' }),
        create(EffectStaticInfoSchema, { kind: EffectStaticInfo_Kind.COMBAT_FOG, sourceCardName: 'Fog' }),
      ],
    ));
    expect(groups).toHaveLength(1);
    expect(groups[0].lines).toHaveLength(2);
    expect(groups[0].source).toBe('Fog');
  });

  it('falls back to detail.cardText only when the line has no description', () => {
    const detail = create(EffectStaticInfoSchema, {
      kind: EffectStaticInfo_Kind.STATIC,
      sourceCardName: 'Glorious Anthem',
      cardText: 'Creatures you control get +1/+1.',
    });
    expect(parseEffectLine('Glorious Anthem', detail).description).toBe('Creatures you control get +1/+1.');
    expect(parseEffectLine('Glorious Anthem: Your Bears get +1/+1.', detail).description)
      .toBe('Your Bears get +1/+1.');
  });

  it('maps END_STEP_DUTY dutyWhen only when explicitly set', () => {
    const combatDuty = create(EffectStaticInfoSchema, {
      kind: EffectStaticInfo_Kind.END_STEP_DUTY,
      sourceCardName: 'Ball Lightning',
      dutyWhen: EffectStaticInfo_DutyWhen.WHEN_END_OF_COMBAT,
    });
    expect(parseEffectLine('Ball Lightning: Sacrifice it.', combatDuty).duration).toBe('endOfCombat');

    const endStepDuty = create(EffectStaticInfoSchema, {
      kind: EffectStaticInfo_Kind.END_STEP_DUTY,
      sourceCardName: 'Sneak Attack',
      dutyWhen: EffectStaticInfo_DutyWhen.WHEN_NEXT_END_STEP,
    });
    expect(parseEffectLine('Sneak Attack: Sacrifice Bear.', endStepDuty).duration).toBe('endOfTurn');

    const cleanupDuty = create(EffectStaticInfoSchema, {
      kind: EffectStaticInfo_Kind.END_STEP_DUTY,
      sourceCardName: 'Act of Treason',
      dutyWhen: EffectStaticInfo_DutyWhen.WHEN_CLEANUP,
    });
    expect(parseEffectLine('Act of Treason: Return Bear.', cleanupDuty).duration).toBe('endOfTurn');

    // proto2 optional enum defaults to WHEN_NEXT_END_STEP when unset; must not add a duration pill.
    const unsetDuty = create(EffectStaticInfoSchema, {
      kind: EffectStaticInfo_Kind.END_STEP_DUTY,
      sourceCardName: 'Mystery Card',
    });
    expect(parseEffectLine('Mystery Card: Do something.', unsetDuty).duration).toBeUndefined();

    const staticDetail = create(EffectStaticInfoSchema, {
      kind: EffectStaticInfo_Kind.STATIC,
      sourceCardName: 'Glorious Anthem',
    });
    expect(parseEffectLine('Glorious Anthem: Creatures you control get +1/+1.', staticDetail).duration).toBeUndefined();

    const upkeepDuty = create(EffectStaticInfoSchema, {
      kind: EffectStaticInfo_Kind.END_STEP_DUTY,
      sourceCardName: 'Pact of Negation',
      dutyWhen: EffectStaticInfo_DutyWhen.WHEN_YOUR_UPKEEP,
    });
    expect(parseEffectLine('Pact of Negation: Pay {3}{U}{U}.', upkeepDuty).duration).toBeUndefined();
  });

  it('ignores details when length does not match effects lines', () => {
    const details = [create(EffectStaticInfoSchema, {
      kind: EffectStaticInfo_Kind.EMBLEM,
      sourceCardName: 'Elspeth',
    })];
    const parsed = parseEffectLines(['Giant Growth: +3/+3.', 'Fog: prevent.'], details);
    expect(parsed.every((line) => line.kind === undefined && !line.emblem)).toBe(true);
  });
});

describe('lines that name the affected creature, as the server writes them', () => {
  const GOADED = 'goaded (attacks each combat if able, and not the goader if able)';
  const goad = (subjectCardName: string) => create(EffectStaticInfoSchema, {
    kind: EffectStaticInfo_Kind.GOAD, sourceCardName: 'Disrupt Decorum', sourcePlayerId: 2, subjectCardName,
  });
  const duty = (subjectCardName: string) => create(EffectStaticInfoSchema, {
    kind: EffectStaticInfo_Kind.END_STEP_DUTY,
    sourceCardName: 'Sneak Attack',
    subjectCardName,
    dutyWhen: EffectStaticInfo_DutyWhen.WHEN_NEXT_END_STEP,
  });
  const dutyText = (name: string) => `${name} (from Sneak Attack) is sacrificed at the beginning of the next end step`;
  /** What a row shows: its header, the card it previews, and its texts. */
  const rows = (lines: string[], details?: ReturnType<typeof goad>[]) => groupEffectLines(parseEffectLines(lines, details))
    .map((group) => [group.source, group.lookupName ?? group.source, group.lines.map((line) => line.description)]);

  it('names every creature one spell goaded, with its own preview', () => {
    const lines = [`Grizzly Bears: ${GOADED}`, `Llanowar Elves: ${GOADED}`];
    const expected = [
      ['Grizzly Bears', 'Grizzly Bears', [GOADED]],
      ['Llanowar Elves', 'Llanowar Elves', [GOADED]],
    ];
    expect(rows(lines, [goad('Grizzly Bears'), goad('Llanowar Elves')])).toEqual(expected);
    expect(rows(lines)).toEqual(expected);
  });

  it('puts each creature from Sneak Attack under its own name', () => {
    const lines = [`Serra Angel: ${dutyText('Serra Angel')}`, `Shivan Dragon: ${dutyText('Shivan Dragon')}`];
    const expected = [
      ['Serra Angel', 'Serra Angel', [dutyText('Serra Angel')]],
      ['Shivan Dragon', 'Shivan Dragon', [dutyText('Shivan Dragon')]],
    ];
    expect(rows(lines, [duty('Serra Angel'), duty('Shivan Dragon')])).toEqual(expected);
    expect(rows(lines)).toEqual(expected);
  });

  it('keeps a creature name with ": " in it whole', () => {
    expect(rows([`Ach! Hans: Run: ${GOADED}`], [goad('Ach! Hans: Run')])).toEqual([['Ach! Hans: Run', 'Ach! Hans: Run', [GOADED]]]);
  });

  it('still puts the lines of one planeswalker in one row', () => {
    const detail = create(EffectStaticInfoSchema, { kind: EffectStaticInfo_Kind.STATIC, sourceCardName: 'Elspeth, Sun\'s Champion' });
    expect(rows(
      ['Elspeth, Sun\'s Champion: Creatures you control get +2/+2.', 'Elspeth, Sun\'s Champion: Creatures you control have flying.'],
      [detail, detail],
    )).toHaveLength(1);
  });
});
