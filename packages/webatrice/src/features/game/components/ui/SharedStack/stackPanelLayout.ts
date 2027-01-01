/**
 * Where the stack panel (and its empty drop hint) sits until it is dragged: the bottom-right of the board (the floating
 * action rail is kept clear of it; on a phone it sits above the rail, see .action-rail in Game.css).
 * The local seat holds the bottom row, so the panel covers the empty end of your own
 * battlefield instead of an opponent's seat, the seat tabs on a phone-sized board, or their zone buttons.
 */
export const STACK_PANEL_ANCHOR = 'right-3 bottom-3';
/**
 * The panel's tallest: its top stops 12px below the board's middle, inside the bottom row of every layout (a
 * two-player board splits 50/50, the focus layout gives the bottom row 56%). The list inside scrolls past that.
 */
export const STACK_PANEL_MAX_HEIGHT = 'max-h-[calc(50%-24px)]';

export const CARD_W = 148;
const CARD_H = Math.round((CARD_W * 102) / 72);
const HEADER_H = 20;
export const ITEM_H = CARD_H + HEADER_H;
/** How much of each earlier stack object peeks out above the next one. */
export const PEEK_PX = 56;
export const OVERLAP_PX = ITEM_H - PEEK_PX;

export const STACK_CARD_SIZE_VARS = {
  '--card-width': `${CARD_W}px`,
  '--card-height': `${CARD_H}px`,
} as React.CSSProperties;
