import { create } from '@bufbuild/protobuf';
import {
  CombatAssignmentSchema,
  type CombatAssignment,
  type Response_CombatDamagePlan,
  type ServerInfo_Combat,
} from '@autotrice/sockatrice/generated';

/** One place an attacker's damage can go: a blocker, or (trample) the player, planeswalker or battle it attacks. */
export interface DivisionTarget {
  playerId: number;
  /** The blocking creature, the attacked planeswalker or battle, or -1 for the attacked player. */
  cardId: number;
  /** What the attacker tramples over to, rather than a blocker. */
  over?: boolean;
  /** What the server planned for it. For a blocker of a trampler this is the lethal damage it needs. */
  planned: number;
}

/** An attacker whose damage the player may divide differently from the server's default. */
export interface Division {
  attackerPlayerId: number;
  attackerCardId: number;
  /** All the combat damage it deals: the sum of what it is planned to deal. */
  total: number;
  trample: boolean;
  targets: DivisionTarget[];
}

const key = (playerId: number, cardId: number) => `${playerId}:${cardId}`;

/** Key of an amount in an edit: the attacker and the target. */
export function amountKey(division: Division, target: DivisionTarget): string {
  return `${key(division.attackerPlayerId, division.attackerCardId)}>${key(target.playerId, target.cardId)}`;
}

/**
 * The attackers the player can divide (CR 510.1c): those blocked by more than one creature, and tramplers that
 * the plan sends damage over a blocker to what they attack. Attackers the server left to the players, or that deal no
 * damage, are not offered.
 */
export function divisibleAttackers(plan: Response_CombatDamagePlan, combat: ServerInfo_Combat | null | undefined): Division[] {
  const out: Division[] = [];
  for (const attack of combat?.attack ?? []) {
    const lines = plan.assignment.filter(
      (a) => a.sourcePlayerId === attack.attackerPlayerId && a.sourceCardId === attack.attackerCardId,
    );
    const blockers = attack.blocker.filter((b) => b.cardId !== -1);
    if (lines.length === 0 || blockers.length === 0) {
      continue;
    }
    // The server marks trample over only on damage to a player, not to a planeswalker or a battle.
    const over = lines.find((a) => a.trampleOver && a.targetCardId === -1)
      ?? (attack.defenderCardId !== -1
        ? lines.find((a) => a.targetPlayerId === attack.defenderPlayerId && a.targetCardId === attack.defenderCardId
          && !blockers.some((b) => b.playerId === a.targetPlayerId && b.cardId === a.targetCardId))
        : undefined);
    if (blockers.length < 2 && !over) {
      continue;
    }
    const plannedTo = (playerId: number, cardId: number) =>
      lines
        .filter((a) => a.targetPlayerId === playerId && a.targetCardId === cardId)
        .reduce((sum, a) => sum + a.amount, 0);
    const targets: DivisionTarget[] = blockers.map((b) => ({
      playerId: b.playerId,
      cardId: b.cardId,
      planned: plannedTo(b.playerId, b.cardId),
    }));
    if (over) {
      targets.push({ playerId: over.targetPlayerId, cardId: over.targetCardId, planned: over.amount, over: true });
    }
    const total = targets.reduce((sum, t) => sum + t.planned, 0);
    if (total <= 0) {
      continue;
    }
    out.push({
      attackerPlayerId: attack.attackerPlayerId,
      attackerCardId: attack.attackerCardId,
      total,
      trample: !!over,
      targets,
    });
  }
  return out;
}

export type DivisionProblem =
  | { kind: 'total'; assigned: number; total: number }
  | { kind: 'lethalFirst' };

/**
 * What is wrong with @p amounts for @p division, or null when it may be dealt: the amounts must add up to the
 * attacker's damage, and damage may trample over only once every blocker is assigned lethal damage.
 */
export function divisionProblem(division: Division, amounts: ReadonlyMap<string, number>): DivisionProblem | null {
  const amountOf = (t: DivisionTarget) => amounts.get(amountKey(division, t)) ?? t.planned;
  const assigned = division.targets.reduce((sum, t) => sum + amountOf(t), 0);
  if (assigned !== division.total) {
    return { kind: 'total', assigned, total: division.total };
  }
  if (division.trample) {
    const trampled = division.targets.filter((t) => t.over).reduce((sum, t) => sum + amountOf(t), 0);
    const short = division.targets.some((t) => !t.over && amountOf(t) < t.planned);
    if (trampled > 0 && short) {
      return { kind: 'lethalFirst' };
    }
  }
  return null;
}

/**
 * The whole deal with @p amounts applied: every line of the plan, with the divided attackers' lines replaced by
 * one line per target. The server applies assignments as sent, so lines for everything else (blockers' damage,
 * unblocked attackers) are kept as planned, and new lines copy the attacker's lifelink and deathtouch.
 */
export function assignmentsWith(
  plan: Response_CombatDamagePlan,
  divisions: readonly Division[],
  amounts: ReadonlyMap<string, number>,
): CombatAssignment[] {
  const divided = new Set(divisions.map((d) => key(d.attackerPlayerId, d.attackerCardId)));
  const out = plan.assignment.filter((a) => !divided.has(key(a.sourcePlayerId, a.sourceCardId)));
  for (const division of divisions) {
    const lines = plan.assignment.filter(
      (a) => a.sourcePlayerId === division.attackerPlayerId && a.sourceCardId === division.attackerCardId,
    );
    const template = lines[0];
    for (const target of division.targets) {
      const amount = amounts.get(amountKey(division, target)) ?? target.planned;
      if (amount <= 0) {
        continue;
      }
      const planned = lines.find((a) => a.targetPlayerId === target.playerId && a.targetCardId === target.cardId);
      out.push(
        create(CombatAssignmentSchema, {
          sourcePlayerId: division.attackerPlayerId,
          sourceCardId: division.attackerCardId,
          targetPlayerId: target.playerId,
          targetCardId: target.cardId,
          amount,
          lifelink: template?.lifelink ?? false,
          deathtouch: template?.deathtouch ?? false,
          commander: planned?.commander ?? false,
          poison: planned?.poison ?? false,
          trampleOver: target.cardId === -1,
        }),
      );
    }
  }
  return out;
}
