import type { Enriched } from '@autotrice/data';

export interface RollOffRound {
  rolls: { playerId: number; value: number }[];
  /** Players who rolled the round's highest value; more than one means they roll again. */
  leaders: number[];
}

/**
 * Splits the server's roll-off into rounds: everyone rolls once, then only the players tied for the
 * highest roll again. A round ends when a player who already rolled in it rolls again.
 */
export function rollOffRounds(rollOff: Enriched.FirstPlayerRollOff): RollOffRound[] {
  const rounds: RollOffRound[] = [];
  let current: RollOffRound['rolls'] = [];
  const close = () => {
    if (current.length === 0) {
      return;
    }
    const best = Math.max(...current.map((roll) => roll.value));
    rounds.push({ rolls: current, leaders: current.filter((roll) => roll.value === best).map((roll) => roll.playerId) });
    current = [];
  };
  for (const roll of rollOff.rolls) {
    if (current.some((earlier) => earlier.playerId === roll.playerId)) {
      close();
    }
    current.push(roll);
  }
  close();
  return rounds;
}
