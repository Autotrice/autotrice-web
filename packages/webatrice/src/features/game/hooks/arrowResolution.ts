
import { ZoneName } from '@autotrice/sockatrice';
import { ArrowColor, type ColorRGBA } from '@app/types';

import type { ArrowTarget, PlayerTargetCommands } from '../components/ui/PlayerBoard/playerBoard.types';

export interface ArrowSource {
  playerId: number;
  zone: string;
  cardId: number;
}

export type ArrowPlan =
  | { kind: 'none' }
  | { kind: 'arrow'; source: ArrowSource; target: ArrowTarget }
  | { kind: 'playThenArrow'; source: ArrowSource; target: ArrowTarget }
  | { kind: 'attack'; cardId: number; defenderPlayerId: number; defenderCardId?: number }
  | { kind: 'block'; cardId: number; attackerPlayerId: number; attackerCardId: number }
  | { kind: 'attach'; sourcePlayerId: number; sourceCardIds: readonly number[]; target: { playerId: number; cardId: number } };

export interface ArrowModifiers {
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}

/** What a right-button drag should do. `resolvesPick` and `suppressed` are not wire commands. */
export type DragGesturePlan = ArrowPlan | { kind: 'resolvesPick' } | { kind: 'suppressed' };

const isSameCard = (source: ArrowSource, target: ArrowTarget) =>
  target.kind === 'card'
  && target.playerId === source.playerId
  && target.zone === source.zone
  && target.cardId === source.cardId;

/**
 * `canAttack` is true while the local player may declare attackers (automated card effects,
 * their declare attackers step). Then a battlefield card of theirs dropped on an opponent's seat
 * declares an attack on that player instead of drawing an arrow.
 *
 * `canBlockAttacker` is set while the local player may declare blockers; it answers whether a
 * battlefield card is an attacker they may block. A battlefield card of theirs dropped on such an
 * attacker declares a block instead of drawing an arrow.
 */
export function planArrow(
  source: ArrowSource,
  target: ArrowTarget,
  localPlayerId: number | undefined,
  canAttack = false,
  canBlockAttacker?: (playerId: number, cardId: number) => boolean,
  canAttackCard?: (playerId: number, cardId: number) => boolean,
): ArrowPlan {
  if (isSameCard(source, target)) {
    return { kind: 'none' };
  }
  if (
    canBlockAttacker
    && source.zone === ZoneName.TABLE
    && source.playerId === localPlayerId
    && target.kind === 'card'
    && target.zone === ZoneName.TABLE
    && target.playerId !== localPlayerId
    && canBlockAttacker(target.playerId, target.cardId)
  ) {
    return { kind: 'block', cardId: source.cardId, attackerPlayerId: target.playerId, attackerCardId: target.cardId };
  }
  if (
    canAttack
    && source.zone === ZoneName.TABLE
    && source.playerId === localPlayerId
    && target.kind === 'player'
    && target.playerId !== localPlayerId
  ) {
    return { kind: 'attack', cardId: source.cardId, defenderPlayerId: target.playerId };
  }
  if (
    canAttack
    && canAttackCard
    && source.zone === ZoneName.TABLE
    && source.playerId === localPlayerId
    && target.kind === 'card'
    && target.zone === ZoneName.TABLE
    && target.playerId !== localPlayerId
    && canAttackCard(target.playerId, target.cardId)
  ) {
    return { kind: 'attack', cardId: source.cardId, defenderPlayerId: target.playerId, defenderCardId: target.cardId };
  }
  const fromLocalHand = source.zone === ZoneName.HAND && source.playerId === localPlayerId;
  const toHand = target.kind === 'card' && target.zone === ZoneName.HAND;
  return { kind: fromLocalHand && !toHand ? 'playThenArrow' : 'arrow', source, target };
}

export interface DragGesture {
  source: ArrowSource;
  target: ArrowTarget;
  localPlayerId: number | undefined;
  canAttack?: boolean;
  canBlockAttacker?: (playerId: number, cardId: number) => boolean;
  canAttackCard?: (playerId: number, cardId: number) => boolean;
  /** The game automates card effects, so a drag is a rules action instead of a free annotation. */
  automateCardEffects: boolean;
  /** A modifier key was held: the drag is a manual, coloured annotation. */
  annotation: boolean;
  /** The server pick already in flight, if any. */
  pending?: 'arrow' | 'attach' | null;
}

/**
 * Splits the one right-button drag gesture. With automation off it is exactly `planArrow`.
 * With automation on it first serves a pick already in flight, then keeps a modifier-key drag
 * as a manual annotation, then keeps combat declares, and drops the plain arrow draws that the
 * targeting mode now owns.
 */
export function planDragGesture({
  source,
  target,
  localPlayerId,
  canAttack = false,
  canBlockAttacker,
  canAttackCard,
  automateCardEffects,
  annotation,
  pending,
}: DragGesture): DragGesturePlan {
  if (isSameCard(source, target)) {
    return { kind: 'none' };
  }
  const plan = planArrow(source, target, localPlayerId, canAttack, canBlockAttacker, canAttackCard);
  if (pending === 'arrow' && plan.kind === 'playThenArrow') {
    return { kind: 'suppressed' };
  }
  if (!automateCardEffects) {
    return plan;
  }
  if (pending === 'arrow' || pending === 'attach') {
    return { kind: 'resolvesPick' };
  }
  if (annotation) {
    return { kind: 'arrow', source, target };
  }
  if (plan.kind === 'arrow' || plan.kind === 'playThenArrow') {
    return { kind: 'suppressed' };
  }
  return plan;
}

export function planAttach(sourcePlayerId: number, sourceCardIds: readonly number[], target: ArrowTarget): ArrowPlan {
  if (
    target.kind !== 'card'
    || target.zone !== ZoneName.TABLE
    || target.attached
    || (target.playerId === sourcePlayerId && sourceCardIds.includes(target.cardId))
  ) {
    return { kind: 'none' };
  }
  return { kind: 'attach', sourcePlayerId, sourceCardIds, target: { playerId: target.playerId, cardId: target.cardId } };
}

export function arrowColorForModifiers(modifiers: ArrowModifiers): ColorRGBA {
  if (modifiers.ctrlKey) {
    return ArrowColor.YELLOW;
  }
  if (modifiers.altKey) {
    return ArrowColor.BLUE;
  }
  if (modifiers.shiftKey) {
    return ArrowColor.GREEN;
  }
  return ArrowColor.RED;
}

export function sendArrowPlan(
  plan: ArrowPlan,
  commandsFor: (playerId: number) => PlayerTargetCommands,
  color: ColorRGBA = ArrowColor.RED,
  declareAttack?: (cardId: number, defenderPlayerId: number, defenderCardId?: number) => void,
  declareBlock?: (cardId: number, attackerPlayerId: number, attackerCardId: number) => void,
): void {
  switch (plan.kind) {
    case 'attack':
      if (plan.defenderCardId != null) {
        declareAttack?.(plan.cardId, plan.defenderPlayerId, plan.defenderCardId);
      } else {
        declareAttack?.(plan.cardId, plan.defenderPlayerId);
      }
      return;
    case 'block':
      declareBlock?.(plan.cardId, plan.attackerPlayerId, plan.attackerCardId);
      return;
    case 'arrow':
      commandsFor(plan.source.playerId).createArrow(plan.source.cardId, plan.source.zone, plan.target, color);
      return;
    case 'playThenArrow':
      commandsFor(plan.source.playerId).playAndCreateArrow(plan.source.cardId, plan.target, color);
      return;
    case 'attach': {
      const commands = commandsFor(plan.sourcePlayerId);
      for (const cardId of plan.sourceCardIds) {
        commands.attach(cardId, plan.target);
      }
      return;
    }
    case 'none':
      return;
  }
}
