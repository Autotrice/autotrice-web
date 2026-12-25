/** A card as a board shows it: `ownerPlayerId` is the player whose table it is on, absent for the board's own cards. */
export interface BoardCardRef {
  id: string;
  ownerPlayerId?: number;
}

/** Whether the card is on this player's own table, not another player's card shown here because it is attached. */
export function isOwnBoardCard(card: Pick<BoardCardRef, 'ownerPlayerId'>, boardPlayerId: number | undefined): boolean {
  return card.ownerPlayerId == null || boardPlayerId == null || card.ownerPlayerId === boardPlayerId;
}

/**
 * The key of a card among all the cards one player's board shows. Card ids count from 0 for every player, so another
 * player's card attached here can have the id of one of this player's own: such a card's key also names its owner.
 * An own card's key is its plain id. The key is never sent to the server; that takes `Number(card.id)`.
 */
export function boardCardKey(card: BoardCardRef, boardPlayerId: number | undefined): string {
  return isOwnBoardCard(card, boardPlayerId) ? card.id : `${card.ownerPlayerId}:${card.id}`;
}

/** Whether two cards shown on one player's board are the same card, by owner and id; false for a card without an id. */
export function isSameBoardCard(a: Partial<BoardCardRef>, b: Partial<BoardCardRef>, boardPlayerId: number | undefined): boolean {
  return a.id != null && a.id === b.id && (a.ownerPlayerId ?? boardPlayerId) === (b.ownerPlayerId ?? boardPlayerId);
}
