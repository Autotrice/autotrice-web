import { create } from '@bufbuild/protobuf';
import { ServerInfo_CombatSchema } from '@autotrice/sockatrice/generated';
import { ZoneName } from '@autotrice/sockatrice';
import type { GameEntry } from '@autotrice/data';

/**
 * Combat states for the layout harness (`?combat=attack`, `block` or `unblocked`, four players, local seat 1 "Alex").
 * attack: Alex declares three attackers at two defenders, nothing confirmed yet (defender chips and attack summary).
 * block: Ravi attacks Alex with three creatures and Kess with one; Alex has one block assigned (block panel, the tallest bar).
 * unblocked: the same attacks with no block assigned (the No blocks button shows).
 */
export type CombatMode = 'attack' | 'block' | 'unblocked';

const PHASE_DECLARE_ATTACKERS = 5;
const PHASE_DECLARE_BLOCKERS = 6;

function cardId(game: GameEntry, playerId: number, name: string, nth = 0): number {
  const table = game.players[playerId]?.zones[ZoneName.TABLE];
  const matches = Object.values(table?.byId ?? {}).filter((c) => c.name === name);
  const found = matches[nth];
  if (!found) {
    throw new Error(`combat fixture: no ${name} #${nth} for player ${playerId}`);
  }
  return found.id;
}

const attackOf = (
  attackerPlayerId: number, attackerCardId: number, defenderPlayerId: number,
  blockers: { playerId: number; cardId: number }[] = [],
) =>
  ({ attackerPlayerId, attackerCardId, defenderPlayerId, defenderCardId: -1, blocker: blockers });

export function applyCombatFixture(game: GameEntry, mode: CombatMode): GameEntry {
  game.info.automateCardEffects = true;
  if (mode === 'attack') {
    game.activePlayerId = 1;
    game.activePhase = PHASE_DECLARE_ATTACKERS;
    game.combat = create(ServerInfo_CombatSchema, {
      attack: [
        attackOf(1, cardId(game, 1, 'Eternal Witness'), 2),
        attackOf(1, cardId(game, 1, 'Soldier Token', 0), 2),
        attackOf(1, cardId(game, 1, 'Soldier Token', 1), 3),
      ],
    });
    return game;
  }
  game.activePlayerId = 4;
  game.activePhase = PHASE_DECLARE_BLOCKERS;
  const sage = cardId(game, 4, 'Evolution Sage');
  game.combat = create(ServerInfo_CombatSchema, {
    attackersConfirmed: true,
    attack: [
      attackOf(4, cardId(game, 4, 'Atraxa, Praetors\' Voice'), 1),
      attackOf(4, sage, 1, mode === 'block' ? [{ playerId: 1, cardId: cardId(game, 1, 'Eternal Witness') }] : []),
      attackOf(4, cardId(game, 4, 'Sowing Mycospawn'), 1),
      attackOf(4, cardId(game, 4, 'Livio, Oathsworn Sentinel'), 2),
    ],
  });
  return game;
}
