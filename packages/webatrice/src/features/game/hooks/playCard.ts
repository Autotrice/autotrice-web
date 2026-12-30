import { ZoneName, type ZoneNameValue } from '@autotrice/sockatrice';
import type { WebClient } from '@autotrice/sockatrice';
import { Command_MoveCard_Intent } from '@autotrice/sockatrice/generated';
import {
  placementForCard,
  isLandFrontFace,
  playedCardFields,
  resolveCardTableRow,
  STACK_TABLE_ROW,
} from '../components/battlefield/Battlefield/cardPlacement';
import { readCardPlacement } from '../components/battlefield/Battlefield/readCardPlacement';
import { COMMAND_ZONE } from '../components/ui/GameBoardCell/useCommanderCommands';
import { applyInvertY } from '../components/battlefield/Battlefield/gridMath';

const TABLEROW_LAND = 0;

/** The card fields a play reads: the id the server addresses and the name to look up. */
export interface PlayableCard {
  id: number;
  name: string;
}

export async function playCardViaTableRow({
  webClient,
  gameId,
  sourcePlayerId,
  sourceZone,
  card,
  faceDown,
  isInverted,
  judgeTargetId,
}: {
  webClient: WebClient;
  gameId: number;
  sourcePlayerId: number;
  sourceZone: string;
  card: PlayableCard;
  faceDown: boolean;
  isInverted: boolean;
  // Owner to run the play as when a judge plays a foreign card (Command_Judge);
  // undefined for own cards (sent bare). See useJudgeTarget.
  judgeTargetId?: number;
}): Promise<ZoneNameValue> {
  // `<tablerow>` is a top-level element on `<card>`, not inside `<prop>`.
  const cardDatabase = await readCardPlacement(card.name);
  const placement = placementForCard(cardDatabase, faceDown);

  if (placement.zone === 'stack') {
    webClient.request.game.moveCard(gameId, {
      startPlayerId: sourcePlayerId,
      startZone: sourceZone,
      cardsToMove: { card: [{ cardId: card.id, faceDown }] },
      targetPlayerId: sourcePlayerId,
      targetZone: ZoneName.STACK,
      x: -1,
      y: 0,
      isReversed: false,
    }, judgeTargetId);
    return ZoneName.STACK;
  }

  const wireY = applyInvertY(placement.visualY, isInverted);

  webClient.request.game.moveCard(gameId, {
    startPlayerId: sourcePlayerId,
    startZone: sourceZone,
    cardsToMove: { card: [{ cardId: card.id, faceDown, ...playedCardFields(cardDatabase, faceDown) }] },
    targetPlayerId: sourcePlayerId,
    targetZone: ZoneName.TABLE,
    x: -1,
    y: wireY,
    isReversed: false,
    // Played from the command zone, a commander is cast even when it skips the stack: its tax goes up.
    ...(sourceZone === COMMAND_ZONE && { intent: Command_MoveCard_Intent.CAST }),
  }, judgeTargetId);
  return ZoneName.TABLE;
}

// Double-click auto-play chain (hand → stack → grave/table). Distinct from
// `playCardViaTableRow`, which is the direct "play now" action from the card
// context menu — that keeps its old routing so an explicit Play still resolves
// in one step. The chain here inserts a stack stop for non-lands so spells
// resolve visibly, mirroring the physical MTG flow and desktop's
// PlayerActions::playCard with "Play all nonlands onto the stack":
//   hand + land           → table (bottom row) — matches the direct-play path
//   hand + instant/sorc   → stack
//   hand + other non-land → stack, or table when `playToStack` is off
//   stack + instant/sorc  → graveyard
//   stack + other         → table at the appropriate row (fall back to `playCardViaTableRow`)
//   any other source      → delegate to `playCardViaTableRow` (unchanged behavior)
export async function autoPlayCard(args: {
  webClient: WebClient;
  gameId: number;
  sourcePlayerId: number;
  sourceZone: string;
  card: PlayableCard;
  faceDown: boolean;
  isInverted: boolean;
  judgeTargetId?: number;
  playToStack?: boolean;
}): Promise<ZoneNameValue> {
  const { webClient, gameId, sourcePlayerId, sourceZone, card, faceDown, judgeTargetId, playToStack = true } = args;

  if (faceDown) {
    return playCardViaTableRow(args);
  }

  if (sourceZone === ZoneName.HAND) {
    const placement = await readCardPlacement(card.name);
    const tablerow = resolveCardTableRow(placement);
    // A land play never uses the stack, whatever row the database files the card under.
    // A basic land is a land by its name even when no card data is found (#2071).
    if (isLandFrontFace(placement, card.name) || tablerow === TABLEROW_LAND || (!playToStack && tablerow !== STACK_TABLE_ROW)) {
      return playCardViaTableRow(args);
    }
    webClient.request.game.moveCard(gameId, {
      startPlayerId: sourcePlayerId,
      startZone: sourceZone,
      cardsToMove: { card: [{ cardId: card.id, faceDown }] },
      targetPlayerId: sourcePlayerId,
      targetZone: ZoneName.STACK,
      x: -1,
      y: 0,
      isReversed: false,
    }, judgeTargetId);
    return ZoneName.STACK;
  }

  if (sourceZone === ZoneName.STACK) {
    const tablerow = resolveCardTableRow(await readCardPlacement(card.name));
    if (tablerow === STACK_TABLE_ROW) {
      webClient.request.game.moveCard(gameId, {
        startPlayerId: sourcePlayerId,
        startZone: sourceZone,
        cardsToMove: { card: [{ cardId: card.id, faceDown }] },
        targetPlayerId: sourcePlayerId,
        targetZone: ZoneName.GRAVE,
        x: 0,
        y: 0,
        isReversed: false,
      }, judgeTargetId);
      return ZoneName.GRAVE;
    }
    return playCardViaTableRow(args);
  }

  return playCardViaTableRow(args);
}
