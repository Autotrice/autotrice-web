import type { ServerInfo_Combat } from '@cockatrice/sockatrice/generated';

/** A creature, planeswalker or battle on the battlefield. */
export interface CardRef {
  playerId: number;
  cardId: number;
}

/** What an attack or a strike is aimed at: a permanent, or a player's life total. */
export type CombatTarget = { kind: 'card'; card: CardRef } | { kind: 'player'; playerId: number };

export type CombatEvent =
  /** A creature was declared as an attacker. */
  | { kind: 'attack'; attacker: CardRef; target: CombatTarget }
  /** A creature was declared as a blocker of @p attacker. */
  | { kind: 'block'; blocker: CardRef; attacker: CardRef }
  /** Combat damage was dealt: @p attacker hits @p target, which takes the blow if it is a player or an unblocked permanent. */
  | { kind: 'strike'; attacker: CardRef; target: CombatTarget; hitsTarget: boolean };

const key = (card: CardRef) => `${card.playerId}:${card.cardId}`;

function defenderOf(attack: ServerInfo_Combat['attack'][number]): CombatTarget {
  return attack.defenderCardId >= 0
    ? { kind: 'card', card: { playerId: attack.defenderPlayerId, cardId: attack.defenderCardId } }
    : { kind: 'player', playerId: attack.defenderPlayerId };
}

/** What changed in combat between two server states, as the moments worth animating. */
export function combatEvents(previous: ServerInfo_Combat | undefined, next: ServerInfo_Combat | undefined): CombatEvent[] {
  if (!next) {
    return [];
  }
  const events: CombatEvent[] = [];
  const before = new Map((previous?.attack ?? []).map((attack) => [
    key({ playerId: attack.attackerPlayerId, cardId: attack.attackerCardId }),
    new Set(attack.blocker.map((blocker) => key({ playerId: blocker.playerId, cardId: blocker.cardId }))),
  ]));

  for (const attack of next.attack) {
    const attacker = { playerId: attack.attackerPlayerId, cardId: attack.attackerCardId };
    const blockersBefore = before.get(key(attacker));
    if (!blockersBefore) {
      events.push({ kind: 'attack', attacker, target: defenderOf(attack) });
    }
    for (const { playerId, cardId } of attack.blocker) {
      const blocker = { playerId, cardId };
      if (!blockersBefore?.has(key(blocker))) {
        events.push({ kind: 'block', blocker, attacker });
      }
    }
  }

  if (next.damageStep > (previous?.damageStep ?? 0)) {
    for (const attack of next.attack) {
      const attacker = { playerId: attack.attackerPlayerId, cardId: attack.attackerCardId };
      const firstBlocker = attack.blocker[0];
      if (firstBlocker) {
        const blocker = { playerId: firstBlocker.playerId, cardId: firstBlocker.cardId };
        events.push({ kind: 'strike', attacker, target: { kind: 'card', card: blocker }, hitsTarget: false });
      } else if (!attack.blocked) {
        events.push({ kind: 'strike', attacker, target: defenderOf(attack), hitsTarget: true });
      }
    }
  }
  return events;
}

/** Cards whose marked damage went up, from `playerId:cardId` → damage maps. */
export function newlyDamaged(previous: ReadonlyMap<string, number>, next: ReadonlyMap<string, number>): CardRef[] {
  const hit: CardRef[] = [];
  next.forEach((damage, id) => {
    if (damage > (previous.get(id) ?? 0)) {
      const [playerId, cardId] = id.split(':').map(Number);
      hit.push({ playerId, cardId });
    }
  });
  return hit;
}
