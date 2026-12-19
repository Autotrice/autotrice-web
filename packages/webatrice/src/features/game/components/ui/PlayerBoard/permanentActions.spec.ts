import { permanentActionsFor, type PermanentActionInput } from './permanentActions';

const BASE: PermanentActionInput = {
  isSelf: true,
  readOnly: false,
  zone: 'battlefield',
  selectedCount: 1,
  tapped: false,
  isCreature: true,
  canAct: true,
  canAttack: false,
  canBlock: false,
  abilityCount: 0,
};

describe('permanentActionsFor', () => {
  it.each([
    ['an opponent', { isSelf: false }],
    ['a multi-selection', { selectedCount: 2 }],
    ['another zone', { zone: 'hand' }],
    ['a read-only game', { readOnly: true }],
  ] as const)('returns no actions for %s', (_, over) => {
    expect(permanentActionsFor({ ...BASE, ...over })).toEqual([]);
  });

  it('puts Attack before Tap on an untapped creature in the attackers step, and ends with More', () => {
    expect(permanentActionsFor({ ...BASE, canAttack: true }))
      .toEqual([{ kind: 'attack' }, { kind: 'tap' }, { kind: 'more' }]);
  });

  it('returns Untap and Activate for a tapped creature with abilities, then More', () => {
    expect(permanentActionsFor({ ...BASE, tapped: true, abilityCount: 2 }))
      .toEqual([{ kind: 'activate' }, { kind: 'untap' }, { kind: 'more' }]);
  });

  it('caps the list at four entries: three actions plus More', () => {
    const actions = permanentActionsFor({
      ...BASE,
      canAttack: true,
      canBlock: true,
      abilityCount: 1,
    });
    expect(actions.map((a) => a.kind)).toEqual(['attack', 'block', 'activate', 'more']);
    expect(actions).toHaveLength(4);
  });

  it('disables Activate and Tap when the player may not act, keeping More enabled', () => {
    const actions = permanentActionsFor({ ...BASE, canAct: false, abilityCount: 1 });
    expect(actions).toEqual([
      { kind: 'activate', disabled: true },
      { kind: 'tap', disabled: true },
      { kind: 'more' },
    ]);
  });
});
