/**
 * What the game is waiting on, derived only from state the client already has: a pending server
 * prompt, the local player's combat affordances, or a non-empty stack waiting for priority.
 */

/** The short line shown after "Waiting on ...": what the player has to do. */
export type WaitingOnDetail =
  | { kind: 'prompt' }
  | { kind: 'attackers' }
  /** Blockers confirmed out of defenders, only carried when more than one player is defending. */
  | { kind: 'blockers'; confirmed?: number; total?: number }
  | { kind: 'damage' }
  | { kind: 'priority' };

export interface WaitingOn {
  kind: 'prompt' | 'combat' | 'priority';
  /** The player the game is waiting on, when the state names one. */
  playerId?: number;
  /** Whether that player is the local one. */
  local: boolean;
  detail: WaitingOnDetail;
}

/** The combat flags the derivation reads (the subset of useCombat's CombatApi it needs). */
export interface WaitingOnCombat {
  canDeclare: boolean;
  canBlock: boolean;
  canDealDamage: boolean;
  isDefending: boolean;
  attackersConfirmed: boolean;
  blocksConfirmedCount: number;
  defenderCount: number;
}

export interface WaitingOnInput {
  /** The pending server prompt, if any. */
  prompt?: { responderPlayerId: number } | undefined;
  /** The local player's combat affordances. */
  combat?: WaitingOnCombat | undefined;
  /** How many cards are on the stack. */
  stackSize: number;
  /** The active player, the priority holder the server names. */
  activePlayerId?: number | undefined;
  localPlayerId?: number | undefined;
}

function isLocal(playerId: number | undefined, localPlayerId: number | undefined): boolean {
  return playerId != null && localPlayerId != null && playerId === localPlayerId;
}

export function deriveWaitingOn({
  prompt,
  combat,
  stackSize,
  activePlayerId,
  localPlayerId,
}: WaitingOnInput): WaitingOn | undefined {
  // A prompt blocks everything: the resolve cannot continue until it is answered.
  if (prompt) {
    return {
      kind: 'prompt',
      playerId: prompt.responderPlayerId,
      local: isLocal(prompt.responderPlayerId, localPlayerId),
      detail: { kind: 'prompt' },
    };
  }
  if (combat) {
    if (combat.canDeclare) {
      return { kind: 'combat', local: true, detail: { kind: 'attackers' } };
    }
    // While attackers are unconfirmed a defender is still waiting on combat to reach them.
    if (combat.canBlock || (combat.isDefending && !combat.attackersConfirmed)) {
      return {
        kind: 'combat',
        local: true,
        detail:
          combat.defenderCount > 1
            ? { kind: 'blockers', confirmed: combat.blocksConfirmedCount, total: combat.defenderCount }
            : { kind: 'blockers' },
      };
    }
    if (combat.canDealDamage) {
      return { kind: 'combat', local: true, detail: { kind: 'damage' } };
    }
  }
  if (stackSize > 0) {
    return {
      kind: 'priority',
      ...(activePlayerId != null ? { playerId: activePlayerId } : {}),
      local: isLocal(activePlayerId, localPlayerId),
      detail: { kind: 'priority' },
    };
  }
  return undefined;
}
