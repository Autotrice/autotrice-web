/**
 * One Escape handler for the whole game view.
 *
 * Game-scope modes (selection, combat declaration, arrow drawing, targeting, overlays) each used to
 * install their own window keydown listener, so a single Escape ran all of them at once. They register
 * here instead: only the highest-priority handler runs, and only that one consumes the key.
 */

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

// The Dialog root is the Modal element; the role lives on the Paper inside it, so match the class.
const MUI_DIALOG_SELECTOR = '.MuiDialog-root';

interface EscapeEntry {
  priority: number;
  handler: (e: KeyboardEvent) => boolean;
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
  if (e.key !== 'Escape' || document.querySelector(MUI_DIALOG_SELECTOR)) {
    return;
  }
  for (const entry of ordered()) {
    if (entry.handler(e)) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
  }
}

function listen() {
  if (!listening) {
    window.addEventListener('keydown', onKeyDown, true);
    listening = true;
  }
}

function unlisten() {
  if (listening && entries.length === 0) {
    window.removeEventListener('keydown', onKeyDown, true);
    listening = false;
  }
}

/**
 * Adds `handler` to the Escape stack. Returns an unregister function; call it from the effect cleanup.
 * The shared capture-phase listener exists only while at least one handler is registered.
 */
export function registerEscape(priority: number, handler: (e: KeyboardEvent) => boolean): () => void {
  const entry: EscapeEntry = { priority, handler };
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
