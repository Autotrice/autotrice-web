import { create } from '@bufbuild/protobuf';
import { ServerInfo_CombatSchema, type ServerInfo_Combat } from '@cockatrice/sockatrice/generated';

import { combatEvents, newlyDamaged } from './combatEvents';

interface AttackSpec {
  attacker: number;
  defender?: number;
  defenderCard?: number;
  blockers?: number[];
  blocked?: boolean;
}

function combat(attacks: AttackSpec[], damageStep = 0): ServerInfo_Combat {
  return create(ServerInfo_CombatSchema, {
    damageStep,
    attack: attacks.map((attack) => ({
      attackerPlayerId: 1,
      attackerCardId: attack.attacker,
      defenderPlayerId: attack.defender ?? 2,
      defenderCardId: attack.defenderCard ?? -1,
      blocker: (attack.blockers ?? []).map((cardId) => ({ playerId: 2, cardId })),
      blocked: attack.blocked ?? (attack.blockers?.length ?? 0) > 0,
    })),
  });
}

describe('combatEvents', () => {
  it('announces each new attacker, aimed at a player or a planeswalker', () => {
    expect(combatEvents(undefined, combat([{ attacker: 10 }, { attacker: 11, defenderCard: 40 }]))).toEqual([
      { kind: 'attack', attacker: { playerId: 1, cardId: 10 }, target: { kind: 'player', playerId: 2 } },
      { kind: 'attack', attacker: { playerId: 1, cardId: 11 }, target: { kind: 'card', card: { playerId: 2, cardId: 40 } } },
    ]);
  });

  it('announces only the blockers that are new', () => {
    const before = combat([{ attacker: 10, blockers: [20] }]);
    expect(combatEvents(before, combat([{ attacker: 10, blockers: [20, 21] }]))).toEqual([
      { kind: 'block', blocker: { playerId: 2, cardId: 21 }, attacker: { playerId: 1, cardId: 10 } },
    ]);
  });

  it('strikes when damage is dealt: blocked attackers hit their blocker, unblocked ones the defender', () => {
    const declared = combat([{ attacker: 10, blockers: [20] }, { attacker: 11 }, { attacker: 12, blocked: true }]);
    const dealt = combat([{ attacker: 10, blockers: [20] }, { attacker: 11 }, { attacker: 12, blocked: true }], 2);
    expect(combatEvents(declared, dealt)).toEqual([
      {
        kind: 'strike',
        attacker: { playerId: 1, cardId: 10 },
        target: { kind: 'card', card: { playerId: 2, cardId: 20 } },
        hitsTarget: false,
      },
      { kind: 'strike', attacker: { playerId: 1, cardId: 11 }, target: { kind: 'player', playerId: 2 }, hitsTarget: true },
    ]);
  });

  it('plays nothing for an unchanged combat, an undo of damage, or no combat', () => {
    const dealt = combat([{ attacker: 10 }], 2);
    expect(combatEvents(dealt, dealt)).toEqual([]);
    expect(combatEvents(dealt, combat([{ attacker: 10 }], 0))).toEqual([]);
    expect(combatEvents(dealt, undefined)).toEqual([]);
  });
});

describe('newlyDamaged', () => {
  it('lists the cards whose damage went up', () => {
    const before = new Map([['2:20', 1], ['2:21', 3]]);
    const after = new Map([['2:20', 4], ['2:21', 3], ['1:10', 2]]);
    expect(newlyDamaged(before, after)).toEqual([{ playerId: 2, cardId: 20 }, { playerId: 1, cardId: 10 }]);
  });
});
