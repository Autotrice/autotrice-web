import { create } from '@bufbuild/protobuf';
import { Response_CombatDamagePlanSchema, ServerInfo_CombatSchema } from '@autotrice/sockatrice/generated';

import { amountKey, assignmentsWith, divisibleAttackers, divisionProblem } from './damageDivision';

const TRAMPLE_COMBAT = create(ServerInfo_CombatSchema, {
  attack: [{
    attackerPlayerId: 1, attackerCardId: 3, defenderPlayerId: 2, defenderCardId: -1, blocked: true,
    blocker: [{ playerId: 2, cardId: 10 }],
  }],
});
const TRAMPLE_PLAN = create(Response_CombatDamagePlanSchema, {
  step: 2, canDeal: true,
  assignment: [
    { sourcePlayerId: 1, sourceCardId: 3, targetPlayerId: 2, targetCardId: 10, amount: 2, lethal: true, lifelink: true },
    {
      sourcePlayerId: 1, sourceCardId: 3, targetPlayerId: 2, targetCardId: -1, amount: 4,
      trampleOver: true, lifelink: true, commander: true,
    },
  ],
});

describe('damageDivision', () => {
  it('offers a trampler over a single blocker, with the blocker\'s lethal damage as its planned amount', () => {
    const [division] = divisibleAttackers(TRAMPLE_PLAN, TRAMPLE_COMBAT);
    expect(division.total).toBe(6);
    expect(division.trample).toBe(true);
    expect(division.targets.map((t) => [t.cardId, t.planned])).toEqual([[10, 2], [-1, 4]]);
  });

  it('keeps the damage a trampler sends to the attacked planeswalker when the division is edited', () => {
    const combat = create(ServerInfo_CombatSchema, {
      attack: [{
        attackerPlayerId: 1, attackerCardId: 3, defenderPlayerId: 2, defenderCardId: 20, blocked: true,
        blocker: [{ playerId: 2, cardId: 10 }, { playerId: 2, cardId: 11 }],
      }],
    });
    const plan = create(Response_CombatDamagePlanSchema, {
      assignment: [10, 11, 20].map((targetCardId) => (
        { sourcePlayerId: 1, sourceCardId: 3, targetPlayerId: 2, targetCardId, amount: 2 }
      )),
    });

    const divisions = divisibleAttackers(plan, combat);
    expect(divisions[0].total).toBe(6);
    expect(divisions[0].targets.map((t) => [t.cardId, t.planned])).toEqual([[10, 2], [11, 2], [20, 2]]);
    const [first, second] = divisions[0].targets;
    const amounts = new Map([[amountKey(divisions[0], first), 1], [amountKey(divisions[0], second), 3]]);
    expect(divisionProblem(divisions[0], amounts)).toEqual({ kind: 'lethalFirst' });
    expect(assignmentsWith(plan, divisions, new Map()).map((a) => [a.targetCardId, a.amount, a.trampleOver]))
      .toEqual([[10, 2, false], [11, 2, false], [20, 2, false]]);
  });

  it('does not offer an attacker with a single blocker and no trample', () => {
    const plan = create(Response_CombatDamagePlanSchema, {
      assignment: [{ sourcePlayerId: 1, sourceCardId: 3, targetPlayerId: 2, targetCardId: 10, amount: 2 }],
    });
    expect(divisibleAttackers(plan, TRAMPLE_COMBAT)).toEqual([]);
  });

  it('lets damage trample over only once every blocker has lethal damage', () => {
    const [division] = divisibleAttackers(TRAMPLE_PLAN, TRAMPLE_COMBAT);
    const [blocker, player] = division.targets;
    const amounts = new Map([[amountKey(division, blocker), 1], [amountKey(division, player), 5]]);
    expect(divisionProblem(division, amounts)).toEqual({ kind: 'lethalFirst' });
    const allOnBlocker = new Map([[amountKey(division, blocker), 6], [amountKey(division, player), 0]]);
    expect(divisionProblem(division, allOnBlocker)).toBeNull();
  });

  it('builds the deal from the plan, keeping the attacker\'s lifelink and the player line\'s commander damage', () => {
    const divisions = divisibleAttackers(TRAMPLE_PLAN, TRAMPLE_COMBAT);
    const [blocker, player] = divisions[0].targets;
    const sent = assignmentsWith(TRAMPLE_PLAN, divisions, new Map([
      [amountKey(divisions[0], blocker), 3],
      [amountKey(divisions[0], player), 3],
    ]));
    expect(sent.map((a) => [a.targetCardId, a.amount, a.lifelink, a.commander, a.trampleOver])).toEqual([
      [10, 3, true, false, false],
      [-1, 3, true, true, true],
    ]);
  });
});
