import { GAME_FOCUS_RING } from '../../components/ui/focusRing';

export const PROMPT_BUTTON = [
  'px-3 py-1.5 rounded-md text-sm font-semibold border border-border-subtle',
  'text-text-primary hover:bg-bg-elevated board-motion transition-colors disabled:opacity-50',
  GAME_FOCUS_RING,
].join(' ');

export const PROMPT_PRIMARY_BUTTON = [
  'px-3 py-1.5 rounded-md text-sm font-semibold bg-accent text-on-accent',
  'hover:bg-accent-hover shadow-glow board-motion transition-colors disabled:opacity-50',
].join(' ');

/** Full-width option row/pill used by prompt bodies that offer a short list of answers. */
export const PROMPT_OPTION = [
  'rounded-md border border-border-subtle bg-bg-base text-left text-sm font-semibold text-text-primary',
  'hover:border-accent hover:bg-bg-elevated board-motion transition-colors',
].join(' ');
