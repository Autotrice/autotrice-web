import type { ReactNode } from 'react';

import type { RadialLayout, RadialPoint, RadialRect, RadialSizing } from './radialGeometry';

/** One option of the radial menu: a round orb on the arc, or a text chip. */
export interface RadialOption {
  /** Stable within one menu; handed back on commit. */
  id: string;
  /** Accessible name, also shown while the orb is highlighted. */
  label: string;
  /** Drawn inside a round option, or before a chip's text (a mana symbol, an ability icon). */
  icon: ReactNode;
  /** A disabled orb can be highlighted to show why, but committing on it cancels. */
  disabled?: boolean;
  /** Shown in place of the label while a disabled orb is highlighted. */
  disabledReason?: string;
  /**
   * Drawn faded, but still pickable: a choice that doesn't help right now (a colour the open cost can't use).
   * Unlike `disabled`, committing on it goes ahead.
   */
  dimmed?: boolean;
  /**
   * Drawn as a text chip in a column beside the card (an activated ability) instead of a round option on the arc.
   * The label is shown in full, never abbreviated: two lines at rest, all of it while highlighted.
   */
  chip?: boolean;
}

/**
 * The play area the menu must stay inside (the battlefield region, not the hand tray or the turn bar), in viewport
 * pixels. Null, or a rect with no area, means "unknown": the window is used instead.
 */
export type RadialBoundsGetter = () => RadialRect | null;

/**
 * What a card offers in the radial menu. Null (or an empty list) means the card has no radial menu,
 * and `open` then does nothing. Lands are the first provider; activated abilities come later.
 */
export type RadialOptionsProvider<TCard> = (card: TCard) => RadialOption[] | null;

/** Optional extras for `open`. */
export interface RadialOpenOptions {
  /**
   * The element holding pointer capture for the gesture that opened the menu. The menu cancels when
   * it loses capture (unless a commit or cancel already closed it).
   */
  captureElement?: Element | null;
  /**
   * Where the gesture started (the press point). Nothing is picked until the pointer has moved out of
   * the dead zone around it. Defaults to the anchor centre.
   */
  pointer?: RadialPoint;
  /**
   * Move keyboard focus to the menu so arrows, Enter and Escape work there (default true). A mode
   * that opens without a deliberate press, such as hover, should pass false so it never takes focus
   * from, say, the chat input. A mode that opens inside pointerdown should expect the browser's
   * mousedown focus change to take focus straight back to the card; the menu stays open (pointer
   * driven) and simply does not hand focus back on close.
   */
  takeFocus?: boolean;
}

/** Snapshot of an open menu, for rendering. */
export interface RadialMenuSession<TCard> {
  card: TCard;
  /** The card rect the menu opened at. */
  anchor: RadialRect;
  /** What is on screen now: the round options and the current page of chips (plus a "More" chip when paged). */
  options: RadialOption[];
  /** Everything the provider offered, before the chip column was paged. */
  allOptions: RadialOption[];
  /** Index of the chip page on show (0 unless there are more chips than fit). */
  page: number;
  layout: RadialLayout;
  /** Index into `options`, or null when nothing is highlighted. */
  highlighted: number | null;
  /** Bumps on every open, so a reopen on the same card remounts cleanly. */
  openId: number;
  sizing: RadialSizing;
  /** Where the gesture started; see `RadialOpenOptions.pointer`. */
  origin: RadialPoint;
  /** The pointer has left the dead zone around `origin` (or the keyboard has picked). */
  armed: boolean;
  takeFocus: boolean;
  /** Focus goes back here when the menu closes: what had focus before the first of a run of opens. */
  returnFocus: HTMLElement | null;
}

/** What `useRadialMenu` returns: the open session plus the lifecycle the activation modes drive. */
export interface RadialMenuController<TCard> {
  session: RadialMenuSession<TCard> | null;
  /** Opens at `anchor` (the card rect). Returns false when the provider offers nothing. */
  open: (card: TCard, anchor: RadialRect, options?: RadialOpenOptions) => boolean;
  /** Pointer moved; updates the highlight. */
  move: (point: RadialPoint) => void;
  /** Highlights an option directly (keyboard, pointer over it); null clears. */
  highlight: (index: number | null) => void;
  /** Steps the highlight forward (1) or back (-1) through the options. */
  step: (direction: 1 | -1) => void;
  /** Release or click: runs onCommit for the highlighted, enabled option; "More" pages the chips; otherwise it is a cancel. */
  commit: () => void;
  /** Closes without picking anything. */
  cancel: () => void;
  /** The session as of now, before React renders it (for gesture listeners reading it between renders). */
  getSession: () => RadialMenuSession<TCard> | null;
}
