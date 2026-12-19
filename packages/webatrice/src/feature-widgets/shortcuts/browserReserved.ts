import { parseSequence } from './shortcutSequence';

export const BROWSER_RESERVED_SEQUENCES: readonly string[] = [
  'F5', 'F11', 'F12',
  'Ctrl+KeyT', 'Ctrl+Shift+KeyT', 'Ctrl+KeyW', 'Ctrl+Shift+KeyW', 'Ctrl+KeyN', 'Ctrl+Shift+KeyN',
  'Ctrl+Tab', 'Ctrl+Shift+Tab', 'Ctrl+PageUp', 'Ctrl+PageDown', 'Alt+F4',
  'Ctrl+Digit1', 'Ctrl+Digit2', 'Ctrl+Digit3', 'Ctrl+Digit4', 'Ctrl+Digit5',
  'Ctrl+Digit6', 'Ctrl+Digit7', 'Ctrl+Digit8', 'Ctrl+Digit9', 'Ctrl+Digit0',
];

/** Canonical compare key for a sequence: modifier names are case-insensitive and
 *  the key code drops its KeyboardEvent.code prefix, so the recorder's
 *  `Ctrl+KeyW` matches hand-written `ctrl+w` or `Ctrl+W`. */
function canonicalSequence(sequence: string): string {
  const parts = sequence.split('+').filter(Boolean);
  const code = parts.pop() ?? '';
  const modifiers = new Set(parts.map((part) => part.toLowerCase()));
  const parsed = parseSequence(
    [
      modifiers.has('ctrl') ? 'Ctrl' : '',
      modifiers.has('alt') ? 'Alt' : '',
      modifiers.has('shift') ? 'Shift' : '',
      modifiers.has('meta') ? 'Meta' : '',
      code,
    ]
      .filter(Boolean)
      .join('+'),
  );
  return [
    parsed.ctrl ? 'ctrl' : '',
    parsed.alt ? 'alt' : '',
    parsed.shift ? 'shift' : '',
    parsed.meta ? 'meta' : '',
    parsed.code.toLowerCase().replace(/^(key|digit)/, ''),
  ]
    .filter(Boolean)
    .join('+');
}

export function isBrowserReserved(sequence: string): boolean {
  const canonical = canonicalSequence(sequence);
  if (!canonical) {
    return false;
  }
  return BROWSER_RESERVED_SEQUENCES.some((reserved) => canonicalSequence(reserved) === canonical);
}
