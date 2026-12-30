/**
 * What the game is waiting on, derived only from state the client already has: a pending server
 * prompt, the local player's combat affordances, other players' pending combat steps, a non-empty
 * stack waiting for priority, or players who still have to keep their opening hand.
 */

import { Phase } from '@autotrice/data';

/** The short line shown after "Waiting on ...": what the player has to do. */
export type WaitingOnDetail =
  | { kind: 'prompt' }
  | { kind: 'attackers' }
  /** Blockers confirmed out of defenders, only carried when more than one player is defending. */
  | { kind: 'blockers'; confirmed?: number; total?: number }
  | { kind: 'damage' }
  | { kind: 'priority' }
  | { kind: 'keepHand' };

export interface WaitingOn {
  kind: 'prompt' | 'combat' | 'priority' | 'keepHand';
  /** The player the game is waiting on, when the state names one. */
  playerId?: number;
  /** Every player the game is waiting on when there are several, for blocks or opening hands (includes playerId). */
  playerIds?: number[];
  /** The card a pending server prompt is about; only on prompts. */
  cardName?: string;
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

/** The server combat state other players' steps are read from (subset of ServerInfo_Combat). */
export interface WaitingOnRemoteCombat {
  attack: readonly { defenderPlayerId: number }[];
  attackersConfirmed: boolean;
  blockersConfirmed: boolean;
  blockersConfirmedPlayerId: readonly number[];
  damageStep: number;
}

export interface WaitingOnInput {
  /** The pending server prompt, if any. */
  prompt?: { responderPlayerId: number; sourceCardName?: string } | undefined;
  /** Card-effect automation is on and the game has started: only then does anyone confirm attackers or blocks. */
  automatedCombat?: boolean | undefined;
  /** The server's combat state, for steps other players have to take. */
  remoteCombat?: WaitingOnRemoteCombat | undefined;
  activePhase?: number | undefined;
  /** Seated, non-conceded players; an eliminated or departed player is never named. */
  seatedPlayerIds?: readonly number[] | undefined;
  /** The local player's combat affordances. */
  combat?: WaitingOnCombat | undefined;
  /** How many cards are on the stack. */
  stackSize: number;
  /** Players who still have to keep their opening hand. */
  keepingPlayerIds?: readonly number[] | undefined;
  /** The active player, the priority holder the server names. */
  activePlayerId?: number | undefined;
  localPlayerId?: number | undefined;
}

/** The store defaults ids to -1 (spectator, no active player); a negative id names nobody. */
function isValidId(id: number | undefined): id is number {
  return id != null && id >= 0;
}

function isLocal(playerId: number | undefined, localPlayerId: number | undefined): boolean {
  return isValidId(playerId) && isValidId(localPlayerId) && playerId === localPlayerId;
}

export function deriveWaitingOn({
  prompt,
  combat,
  remoteCombat,
  automatedCombat,
  activePhase,
  seatedPlayerIds,
  stackSize,
  keepingPlayerIds = [],
  activePlayerId,
  localPlayerId,
}: WaitingOnInput): WaitingOn | undefined {
  // A prompt blocks everything: the resolve cannot continue until it is answered.
  if (prompt) {
    return {
      kind: 'prompt',
      ...(isValidId(prompt.responderPlayerId) ? { playerId: prompt.responderPlayerId } : {}),
      local: isLocal(prompt.responderPlayerId, localPlayerId),
      ...(prompt.sourceCardName ? { cardName: prompt.sourceCardName } : {}),
      detail: { kind: 'prompt' },
    };
  }
  if (combat) {
    if (combat.canDeclare) {
      return { kind: 'combat', local: true, detail: { kind: 'attackers' } };
    }
    // Before attackers are confirmed the wait is on the active player (named below), not on the defender.
    if (combat.canBlock) {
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
  const remote = deriveRemoteCombat({
    remoteCombat, automatedCombat, activePhase, activePlayerId, localPlayerId, seatedPlayerIds, stackSize,
  });
  if (remote) {
    return remote;
  }
  if (stackSize > 0) {
    return {
      kind: 'priority',
      ...(isValidId(activePlayerId) ? { playerId: activePlayerId } : {}),
      local: isLocal(activePlayerId, localPlayerId),
      detail: { kind: 'priority' },
    };
  }
  if (keepingPlayerIds.length > 0) {
    return {
      kind: 'keepHand',
      playerId: keepingPlayerIds[0]!,
      ...(keepingPlayerIds.length > 1 ? { playerIds: [...keepingPlayerIds] } : {}),
      local: keepingPlayerIds.some((id) => isLocal(id, localPlayerId)),
      detail: { kind: 'keepHand' },
    };
  }
  return undefined;
}

/** Steps other players owe in combat: the active player's unconfirmed attackers, defenders' unlocked blocks. */
function deriveRemoteCombat({
  remoteCombat,
  automatedCombat,
  activePhase,
  activePlayerId,
  localPlayerId,
  seatedPlayerIds,
  stackSize,
}: Pick<
  WaitingOnInput,
  'remoteCombat' | 'automatedCombat' | 'activePhase' | 'activePlayerId' | 'localPlayerId' | 'seatedPlayerIds' | 'stackSize'
>):
  | WaitingOn
  | undefined {
  if (!automatedCombat) {
    return undefined;
  }
  const namable = (id: number | undefined): id is number =>
    isValidId(id) && !isLocal(id, localPlayerId) && (seatedPlayerIds == null || seatedPlayerIds.includes(id));
  const attacks = remoteCombat?.attack.length ?? 0;
  if (activePhase === Phase.DeclareAttackers && !remoteCombat?.attackersConfirmed) {
    // With nothing declared yet an empty stack still waits on the attacker; a non-empty one waits for priority.
    if (attacks === 0 && stackSize > 0) {
      return undefined;
    }
    if (namable(activePlayerId)) {
      return { kind: 'combat', playerId: activePlayerId, local: false, detail: { kind: 'attackers' } };
    }
    return undefined;
  }
  if (!remoteCombat || attacks === 0) {
    return undefined;
  }
  if (
    activePhase === Phase.DeclareBlockers
    && remoteCombat.attackersConfirmed
    && !remoteCombat.blockersConfirmed
    && !remoteCombat.damageStep
  ) {
    const defenders = new Set<number>();
    for (const { defenderPlayerId } of remoteCombat.attack) {
      if (seatedPlayerIds == null || seatedPlayerIds.includes(defenderPlayerId)) {
        defenders.add(defenderPlayerId);
      }
    }
    const pending = [...defenders].filter((id) => !remoteCombat.blockersConfirmedPlayerId.includes(id));
    const others = pending.filter(namable);
    if (others.length === 0) {
      return undefined;
    }
    const total = defenders.size;
    return {
      kind: 'combat',
      playerId: others[0]!,
      ...(others.length > 1 ? { playerIds: others } : {}),
      local: false,
      detail:
        total > 1
          ? { kind: 'blockers', confirmed: total - pending.length, total }
          : { kind: 'blockers' },
    };
  }
  return undefined;
}
