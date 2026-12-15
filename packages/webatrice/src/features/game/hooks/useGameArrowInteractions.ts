import { RefObject, useCallback } from 'react';

import type { ColorRGBA } from '@app/types';
import type { ArrowTarget } from '../components/ui/PlayerBoard/playerBoard.types';
import { useTargetCommandsFor } from '../components/ui/GameBoardCell/usePlayerTargetCommands';
import { makeCardKey, type CardRegistry } from '../utils/CardRegistry/CardRegistryContext';
import { planArrow, sendArrowPlan, type ArrowSource } from './arrowResolution';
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

  const onDrop = useCallback((source: ArrowSource, target: ArrowTarget, color: ColorRGBA) => {
    if (targetCommandsFor) {
      const plan = planArrow(
        source,
        target,
        localPlayerId,
        combat.canDeclare,
        combat.canBlock ? combat.isBlockableAttacker : undefined,
        combat.canDeclare ? combat.isAttackablePermanent : undefined,
      );
      sendArrowPlan(
        plan,
        targetCommandsFor,
        color,
        (cardId, defenderPlayerId, defenderCardId) => combat.declare(cardId, defenderPlayerId, defenderCardId),
        (cardId, attackerPlayerId, attackerCardId) => combat.block(cardId, attackerPlayerId, attackerCardId),
      );
    }
  }, [targetCommandsFor, localPlayerId, combat]);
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
