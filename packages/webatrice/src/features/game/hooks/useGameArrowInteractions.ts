import { RefObject, useCallback } from 'react';
import { games } from '@cockatrice/datatrice';

import { useAppSelector } from '@app/store';
import type { ColorRGBA } from '@app/types';
import type { ArrowTarget } from '../components/ui/PlayerBoard/playerBoard.types';
import { useTargetCommandsFor } from '../components/ui/GameBoardCell/usePlayerTargetCommands';
import { makeCardKey, type CardRegistry } from '../utils/CardRegistry/CardRegistryContext';
import { planDragGesture, sendArrowPlan, type ArrowModifiers, type ArrowSource } from './arrowResolution';
import { useArrowDrag, type ArrowDragPreview } from './useArrowDrag';
import { useAutoTargetOnCast } from './useAutoTargetOnCast';
import { useCombat } from './useCombat';
import { useGameAccess } from './useGameAccess';
import { usePendingTarget, type PendingTargetPicker } from './usePendingTarget';

export type { ArrowDragPreview };

export interface GameArrowInteractions {
  arrowSourceKey: string | null;
  arrowTargetKey: string | null;
  dragPreview: ArrowDragPreview | null;
  pendingTarget: PendingTargetPicker;
  pending: boolean;
  handleBoardMouseDown: (e: React.MouseEvent<HTMLDivElement>) => void;
  cancelPendingOnDragStart: () => void;
}

export interface UseGameArrowInteractionsArgs {
  gameId: number | undefined;
  containerRef: RefObject<HTMLDivElement>;
  cardRegistry: CardRegistry;
  readOnly?: boolean;
}

export function useGameArrowInteractions({
  gameId,
  containerRef,
  cardRegistry,
  readOnly,
}: UseGameArrowInteractionsArgs): GameArrowInteractions {
  const { localPlayerId } = useGameAccess(gameId);
  const targetCommandsFor = useTargetCommandsFor(gameId);
  const combat = useCombat({ gameId, readOnly });
  const pendingTarget = usePendingTarget(gameId);
  const { pending } = pendingTarget;
  const automateCardEffects = useAppSelector((state) =>
    gameId != null ? games.Selectors.getGame(state, gameId)?.info.automateCardEffects ?? false : false,
  );

  const onDrop = useCallback((source: ArrowSource, target: ArrowTarget, color: ColorRGBA, modifiers: ArrowModifiers) => {
    if (!targetCommandsFor) {
      return;
    }
    const pendingPick = pendingTarget.pending;
    const plan = planDragGesture({
      source,
      target,
      localPlayerId,
      canAttack: combat.canDeclare,
      canBlockAttacker: combat.canBlock ? combat.isBlockableAttacker : undefined,
      canAttackCard: combat.canDeclare ? combat.isAttackablePermanent : undefined,
      automateCardEffects,
      annotation: modifiers.ctrlKey || modifiers.altKey || modifiers.shiftKey,
      pending: pendingPick?.kind ?? null,
    });
    if (plan.kind === 'resolvesPick') {
      // The pick's `accepts` filter stays in charge: an unaccepted target is a no-op,
      // never a fallback annotation.
      if (pendingPick?.kind === 'attach') {
        pendingTarget.pickAttachTarget(target);
      } else if (pendingPick?.kind === 'arrow' && (!pendingPick.accepts || pendingPick.accepts(target))) {
        pendingTarget.pick(target);
      }
      return;
    }
    if (plan.kind === 'suppressed') {
      return;
    }
    sendArrowPlan(
      plan,
      targetCommandsFor,
      color,
      (cardId, defenderPlayerId, defenderCardId) => combat.declare(cardId, defenderPlayerId, defenderCardId),
      (cardId, attackerPlayerId, attackerCardId) => combat.block(cardId, attackerPlayerId, attackerCardId),
    );
  }, [targetCommandsFor, localPlayerId, combat, automateCardEffects, pendingTarget]);
  const drag = useArrowDrag({ containerRef, cardRegistry, onDrop });
  useAutoTargetOnCast({ gameId, pendingTarget, dragActive: drag.sourceKey != null, readOnly });

  return {
    arrowSourceKey: pending
      ? makeCardKey(pending.source.playerId, pending.source.zone, pending.source.cardId)
      : drag.sourceKey,
    arrowTargetKey: drag.targetKey,
    dragPreview: drag.preview,
    pendingTarget,
    pending: pending != null,
    handleBoardMouseDown: drag.handleBoardMouseDown,
    // Starting a drag (a hand card, a stack card, a panel) must not drop a pending arrow or target pick;
    // Esc, a click on empty board or a pick ends it.
    cancelPendingOnDragStart: () => undefined,
  };
}
