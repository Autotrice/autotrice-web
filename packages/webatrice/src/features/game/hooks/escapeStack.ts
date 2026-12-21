/**
 * One Escape handler for the whole game view.
 *
 * Game-scope modes (selection, combat declaration, arrow drawing, targeting, overlays) each used to
 * install their own window keydown listener, so a single Escape ran all of them at once. They register
 * here instead: only the highest-priority handler runs, and only that one consumes the key.
 *
 * The listener sits on window in the bubble phase, so anything closer to the focus (dialogs, menus,
 * popovers, shortcuts) sees Escape first. Those mark the event handled with preventDefault, and the
 * stack then leaves it alone.
 */

/**
 * Priority of an active card drag. Its layer declines the key and blocks the layers below it, so
 * Escape reaches the drag sensor untouched and the selection survives the cancelled drag.
 */
export const ESCAPE_DRAG = 120;

/** Priority of an open overlay such as the dock drawer. */
export const ESCAPE_OVERLAY = 100;
/** Priority of a pending arrow / attach target pick. */
export const ESCAPE_TARGETING = 80;
/** Priority of an arrow being dragged. */
export const ESCAPE_ARROW = 60;
/** Priority of an armed combat defender or block pick. */
export const ESCAPE_COMBAT = 40;
/** Priority of the card selection. */
export const ESCAPE_SELECTION = 20;

// The MUI dialog root carries role="presentation"; the role="dialog" element is the paper inside it.
// A keepMounted dialog stays in the DOM while closed, marked MuiModal-hidden; skip it.
const MUI_DIALOG_SELECTOR = '.MuiDialog-root:not(.MuiModal-hidden)';

export interface EscapeOptions {
  /**
   * When true the walk stops at this layer even if its handler returns false: the layers below it
   * don't run and the event is left unprevented for other listeners.
   */
  blocking?: boolean;
}

interface EscapeEntry {
  priority: number;
  handler: (e: KeyboardEvent) => boolean;
  blocking: boolean;
}

const entries: EscapeEntry[] = [];
let listening = false;

function ordered(): EscapeEntry[] {
  // Highest priority first; among equals the most recently registered goes first.
  return entries
    .map((entry, index) => ({ entry, index }))
    .sort((a, b) => b.entry.priority - a.entry.priority || b.index - a.index)
    .map(({ entry }) => entry);
}

function onKeyDown(e: KeyboardEvent) {
  if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector(MUI_DIALOG_SELECTOR)) {
    return;
  }
  for (const entry of ordered()) {
    if (entry.handler(e)) {
      // Mark it handled. No stopPropagation: on window in the bubble phase every inner handler has
      // already run, and other window listeners (the drag sensor among them) must still see the key.
      e.preventDefault();
      return;
    }
    if (entry.blocking) {
      return;
    }
  }
}

function listen() {
  if (!listening) {
    window.addEventListener('keydown', onKeyDown);
    listening = true;
  }
}

function unlisten() {
  if (listening && entries.length === 0) {
    window.removeEventListener('keydown', onKeyDown);
    listening = false;
  }
}

/**
 * Adds `handler` to the Escape stack. Returns an unregister function; call it from the effect cleanup.
 * The shared bubble-phase listener exists only while at least one handler is registered.
 */
export function registerEscape(
  priority: number,
  handler: (e: KeyboardEvent) => boolean,
  { blocking = false }: EscapeOptions = {},
): () => void {
  const entry: EscapeEntry = { priority, handler, blocking };
  entries.push(entry);
  listen();
  let registered = true;
  return () => {
    if (!registered) {
      return;
    }
    registered = false;
    const index = entries.indexOf(entry);
    if (index !== -1) {
      entries.splice(index, 1);
    }
    unlisten();
  };
}
