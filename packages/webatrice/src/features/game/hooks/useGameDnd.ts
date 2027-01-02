import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useStore } from 'react-redux';
import { pointerWithin } from '@dnd-kit/core';
import type { Collision, CollisionDetection, DragEndEvent, DragStartEvent } from '@dnd-kit/core';

import { games } from '@autotrice/data';
import { useWebClient } from '@autotrice/data/react';
import { ZoneName } from '@autotrice/sockatrice';
import { type MoveCardParams } from '@autotrice/sockatrice/generated';
import { usePreference } from '@app/hooks';
import { lookupCard } from '@app/services';
import type { RootState } from '@app/store';
import {
  isSeatDragSource,
  isBattlefieldClick,
  isSeatDropZone,
  planSeatMove,
  seatDragOwner,
  seatDropAccepts,
  seatZoneName,
  type SeatDragSource,
  type SeatDropTarget,
} from './seatDropPlan';
import { isStaleLibraryPick, refreshLibraryView } from './libraryViewGuard';
import { useLibraryViewFailure } from './useLibraryViewFailure';
import { ESCAPE_DRAG, registerEscape } from './escapeStack';
import { seatDropPointOf } from '../components/ui/SeatDragContext';
import { noteCardDrop } from '../components/ui/CardFlights/cardFlightStore';
import {
  castableFaceNames,
  faceChoiceCardId,
  graveCastFaceNames,
  isSpellFace,
  supportsActiveFace,
} from '../components/context-menus/CardContextMenu/castFaces';
import { isPermanentSpellFront } from '../components/battlefield/Battlefield/cardPlacement';
import { COMMAND_ZONE } from '../components/ui/GameBoardCell/useCommanderCommands';
import { moveAsFace } from '../components/ui/GameBoardCell/useMoveCard';
import type { ContextMenuItem } from '../components/context-menus/ContextMenu/ContextMenu';

export interface FaceChooser {
  items: ContextMenuItem[];
  anchor: { x: number; y: number };
  label: string;
  /** Close without a choice: plays the front face, or makes the move as it was dropped. */
  dismiss: () => void;
}

export interface GameDnd {
  handleDragStart: (event: DragStartEvent) => void;
  handleDragEnd: (event: DragEndEvent) => void;
  handleDragCancel: () => void;
  collisionDetection: CollisionDetection;
  activeSeatDrag: SeatDragSource | null;
  moveSeatCards: (source: SeatDragSource, target: SeatDropTarget, anchor?: { x: number; y: number }) => void;
  /**
   * Small popup for a card just dropped: the faces of a multi-face card, or stack or battlefield for a permanent from
   * the graveyard, exile or the command zone. Null when none is pending.
   */
  faceChooser: FaceChooser | null;
}

/** Zones other than the hand a permanent can be cast from: a drop from there may be a cast or an effect. */
const CAST_OR_PUT_ZONES: readonly string[] = [ZoneName.GRAVE, ZoneName.EXILE, COMMAND_ZONE];

export interface UseGameDndArgs {
  gameId: number | undefined;
  // Resolves the Command_Judge target for a dragged card's owner (the owner when a
  // judge drags a foreign card, else undefined → bare). Passed in to keep this hook
  // store-decoupled. See useJudgeTarget.
  judgeTarget: (ownerPlayerId: number) => number | undefined;
  isJudge?: boolean;
  cancelPendingArrow: () => void;
  clearSelection?: () => void;
  moveCard?: (params: MoveCardParams) => void;
  /** Like `moveCard`, for a card the player says is put there and not cast: nothing is charged. */
  putCard?: (params: MoveCardParams) => void;
}

function seatCollision(args: Parameters<CollisionDetection>[0], source: SeatDragSource): Collision[] {
  const pointer = args.pointerCoordinates;
  const doc = args.droppableContainers.find((c) => c.node.current)?.node.current?.ownerDocument;
  if (pointer && doc?.elementsFromPoint) {
    const hits = pointerWithin(args);
    for (const element of doc.elementsFromPoint(pointer.x, pointer.y)) {
      const front = args.droppableContainers.find((container) =>
        isSeatDropZone(container.data.current) &&
        hits.some((hit) => hit.id === container.id) &&
        container.node.current?.contains(element),
      );
      if (front) {
        const zone = front.data.current;
        return isSeatDropZone(zone) && seatDropAccepts(zone, source)
          ? hits.filter((hit) => hit.id === front.id)
          : [];
      }
    }
    return [];
  }
  const accepting = args.droppableContainers.filter((container) => {
    const zone = container.data.current;
    return isSeatDropZone(zone) && seatDropAccepts(zone, source);
  });
  const priorityOf = (id: Collision['id']) => {
    const zone = accepting.find((c) => c.id === id)?.data.current;
    return isSeatDropZone(zone) ? zone.priority : 0;
  };
  return pointerWithin({ ...args, droppableContainers: accepting })
    .sort((a, b) => priorityOf(b.id) - priorityOf(a.id));
}

const collisionDetection: CollisionDetection = (args) => {
  const source = args.active.data?.current;
  return isSeatDragSource(source) ? seatCollision(args, source) : [];
};

function useGrabbingCursor(active: boolean) {
  useEffect(() => {
    if (!active) {
      return;
    }
    const previous = document.body.style.cursor;
    document.body.style.cursor = 'grabbing';
    const style = document.createElement('style');
    style.textContent = '*, *::before, *::after { cursor: grabbing !important; }';
    document.head.appendChild(style);
    return () => {
      document.body.style.cursor = previous;
      style.remove();
    };
  }, [active]);
}

export function useGameDnd({
  gameId,
  judgeTarget,
  isJudge = false,
  cancelPendingArrow,
  clearSelection,
  moveCard,
  putCard = moveCard,
}: UseGameDndArgs): GameDnd {
  const { t } = useTranslation();
  const webClient = useWebClient();
  const playToStack = usePreference('playToStack');
  const reportLibraryViewFailure = useLibraryViewFailure();
  const [activeSeatDrag, setActiveSeatDrag] = useState<SeatDragSource | null>(null);
  useGrabbingCursor(activeSeatDrag !== null);

  const store = useStore<RootState>();
  const [faceChooser, setFaceChooser] = useState<FaceChooser | null>(null);
  const openChooserDismiss = useRef<(() => void) | null>(null);

  // While a drag is active it is the top Escape layer. It declines the key and blocks the layers below,
  // so nothing (the selection, say) consumes it and the drag sensor cancels the drag.
  const dragEscape = useRef<(() => void) | null>(null);
  const endDragEscape = useCallback(() => {
    dragEscape.current?.();
    dragEscape.current = null;
  }, []);
  useEffect(() => endDragEscape, [endDragEscape]);

  const handleDragStart = useCallback(
    (event: DragStartEvent) => {
      endDragEscape();
      dragEscape.current = registerEscape(ESCAPE_DRAG, () => false, { blocking: true });
      cancelPendingArrow();
      const data = event.active.data.current;
      if (isSeatDragSource(data)) {
        setActiveSeatDrag({ ...data });
      }
    },
    [cancelPendingArrow, endDragEscape],
  );

  const sendMove = useCallback(
    (source: SeatDragSource, params: MoveCardParams) => {
      if (!moveCard || !gameId) {
        return;
      }
      const judgeTargetId = source.lenderPlayerId == null ? judgeTarget(params.startPlayerId) : undefined;
      if (judgeTargetId != null) {
        webClient.request.game.moveCard(gameId, params, judgeTargetId);
      } else {
        moveCard(params);
      }
    },
    [gameId, webClient, moveCard, judgeTarget],
  );

  const openChooser = useCallback(
    (label: string, anchor: { x: number; y: number }, choices: { label: string; run: () => void }[], onDismiss: () => void) => {
      // A popup still open for an earlier drop is dismissed, so that drop isn't lost.
      openChooserDismiss.current?.();
      let settled = false;
      const settle = (run: () => void) => {
        if (settled) {
          return;
        }
        settled = true;
        openChooserDismiss.current = null;
        setFaceChooser(null);
        run();
      };
      const dismiss = () => settle(onDismiss);
      openChooserDismiss.current = dismiss;
      setFaceChooser({
        label,
        anchor,
        dismiss,
        items: choices.map((choice) => ({ label: choice.label, onClick: () => settle(choice.run) })),
      });
    },
    [],
  );

  // A drop of one face-up hand card onto the stack or battlefield, or of a graveyard card onto the stack, offers its
  // faces when it has more than one castable face and the server honors active_face. Any failure, or a dismissed popup,
  // plays the front face.
  const offerFaces = useCallback(
    async (source: SeatDragSource, params: MoveCardParams, anchor: { x: number; y: number }): Promise<boolean> => {
      const state = store.getState();
      if (!gameId || !supportsActiveFace(games.Selectors.getGame(state, gameId)?.info.rulesCapabilities)) {
        return false;
      }
      const fromGrave = source.zone === 'graveyard';
      const zoneName = fromGrave ? ZoneName.GRAVE : ZoneName.HAND;
      const cardId = faceChoiceCardId(params, zoneName, fromGrave ? [ZoneName.STACK] : [ZoneName.STACK, ZoneName.TABLE]);
      const name = cardId == null
        ? undefined
        : games.Selectors.getZone(state, gameId, params.startPlayerId, zoneName)?.byId[cardId]?.name;
      if (!name) {
        return false;
      }
      let faces: { name: string; asSpell: boolean }[];
      try {
        const meta = await lookupCard(name);
        faces = (fromGrave ? graveCastFaceNames(meta) : castableFaceNames(meta))
          .map((face) => ({ name: face, asSpell: isSpellFace(meta, face, name) }));
      } catch {
        return false;
      }
      if (faces.length === 0) {
        return false;
      }
      openChooser(
        name,
        anchor,
        faces.map((face) => ({
          label: face.name,
          run: () => sendMove(source, moveAsFace(params, { activeFace: face.name, asLand: false, asSpell: face.asSpell })),
        })),
        () => sendMove(source, params),
      );
      return true;
    },
    [store, gameId, sendMove, openChooser],
  );

  // Whether one of a player's own permanents dropped from the graveyard, exile or the command zone onto their
  // battlefield is a cast or put there by an effect can't be told from the drop, so both are offered. A cast takes the
  // stack, where the others can respond (autotrice#1731), and "put" skips the payment a commander's move to the
  // battlefield asks for. A failed lookup or a dismissed popup keeps the drop.
  const offerStack = useCallback(
    async (source: SeatDragSource, params: MoveCardParams, anchor: { x: number; y: number }): Promise<boolean> => {
      const zoneName = seatZoneName(source.zone);
      const cardId = faceChoiceCardId(params, zoneName, [ZoneName.TABLE]);
      const card = cardId == null || !gameId
        ? undefined
        : games.Selectors.getZone(store.getState(), gameId, params.startPlayerId, zoneName)?.byId[cardId];
      if (!card?.name || card.faceDown) {
        return false;
      }
      const meta = await lookupCard(card.name).catch(() => undefined);
      const [toStack] = planSeatMove(source, { zone: 'stack', index: -1 });
      if (!toStack || !isPermanentSpellFront(meta?.faces?.[0]?.typeLine || meta?.typeLine)) {
        return false;
      }
      const cast = () => {
        if (source.zone !== 'graveyard') {
          sendMove(source, toStack);
          return;
        }
        void offerFaces(source, toStack, anchor).then((offered) => {
          if (!offered) {
            sendMove(source, toStack);
          }
        });
      };
      openChooser(
        card.name,
        anchor,
        [
          { label: t('ZoneStack.castCommander'), run: cast },
          { label: t('ZoneStack.commanderToBattlefield'), run: () => putCard?.(params) },
        ],
        () => sendMove(source, params),
      );
      return true;
    },
    [store, gameId, sendMove, putCard, offerFaces, openChooser, t],
  );

  const moveSeatCards = useCallback(
    (source: SeatDragSource, target: SeatDropTarget, anchor?: { x: number; y: number }) => {
      if (moveCard && gameId) {
        // A library view addresses cards by position: if what the player grabbed is no longer there,
        // refuse the drop and show the library as it is now.
        if (source.zone === 'library' && source.lenderPlayerId == null) {
          const state = store.getState();
          const zone = games.Selectors.getZone(state, gameId, source.seatPlayerId, ZoneName.DECK);
          if (isStaleLibraryPick(zone, source.cards)) {
            if (source.seatPlayerId === games.Selectors.getLocalPlayerId(state, gameId)) {
              refreshLibraryView(
                webClient.request.game.dumpZone,
                gameId,
                source.seatPlayerId,
                zone,
                reportLibraryViewFailure,
              );
            }
            clearSelection?.();
            return;
          }
        }
        const plan = planSeatMove(source, target, { judge: isJudge, playToStack });
        const mayChooseFace = source.zone === 'hand' || (source.zone === 'graveyard' && target.zone === 'stack');
        const mayCast = playToStack
          && source.cards.length === 1
          && target.zone === 'battlefield'
          && target.playerId === source.seatPlayerId
          && seatDragOwner(source) === source.seatPlayerId
          && source.lenderPlayerId == null
          && judgeTarget(source.seatPlayerId) == null
          && CAST_OR_PUT_ZONES.includes(seatZoneName(source.zone));
        const single = anchor && (mayChooseFace || mayCast) && plan.length === 1 ? plan[0] : undefined;
        if (single) {
          void (mayCast ? offerStack : offerFaces)(source, single, anchor).then((offered) => {
            if (!offered) {
              sendMove(source, single);
            }
          });
        } else {
          for (const params of plan) {
            sendMove(source, params);
          }
        }
      }
      clearSelection?.();
    },
    [
      gameId,
      moveCard,
      clearSelection,
      isJudge,
      playToStack,
      offerFaces,
      offerStack,
      judgeTarget,
      sendMove,
      store,
      webClient,
      reportLibraryViewFailure,
    ],
  );

  const handleSeatDragEnd = useCallback(
    (event: DragEndEvent, source: SeatDragSource) => {
      setActiveSeatDrag(null);
      const zone = event.over?.data.current;
      const target = isSeatDropZone(zone) ? zone.resolve(seatDropPointOf(event), source) : null;
      if (target && isBattlefieldClick(source, target, event.delta)) {
        // Press and release without meaningful movement is a click: the card stays where it was (#189).
        if (event.activatorEvent) {
          source.onRelease?.(event.activatorEvent as PointerEvent);
        }
      } else if (target) {
        moveSeatCards(source, target, seatDropPointOf(event).pointer);
      } else {
        clearSelection?.();
      }
    },
    [moveSeatCards, clearSelection],
  );

  const handleDragCancel = useCallback(() => {
    endDragEscape();
    setActiveSeatDrag(null);
  }, [endDragEscape]);

  const handleDragEnd = useCallback(
    (event: DragEndEvent) => {
      endDragEscape();
      noteCardDrop();
      const seatSource = event.active.data.current;
      if (isSeatDragSource(seatSource)) {
        handleSeatDragEnd(event, { ...seatSource });
      }
    },
    [handleSeatDragEnd, endDragEscape],
  );

  return useMemo(
    () => ({ handleDragStart, handleDragEnd, handleDragCancel, collisionDetection, activeSeatDrag, moveSeatCards, faceChooser }),
    [handleDragStart, handleDragEnd, handleDragCancel, activeSeatDrag, moveSeatCards, faceChooser],
  );
}
