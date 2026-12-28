import type { ReactNode } from 'react';

import type { RadialLayout, RadialPoint, RadialRect, RadialSizing, RadialStepChrome } from './radialGeometry';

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
   * The label is shown in full, never abbreviated: one line at rest, all of it while highlighted.
   */
  chip?: boolean;
  /** What a chip shows in place of its label (cost symbols drawn as symbols); the label stays its accessible name. */
  text?: ReactNode;
  /** The key that answers this option, exposed as its aria-keyshortcuts (the keys are handled by the asker, not the menu). */
  keyShortcut?: string;
}

/**
 * One step of a pop-out: the options on show and what is being asked. A commit that needs another answer
 * returns the next step; the pop-out stays on the same card and swaps its options for these.
 */
export interface RadialStep {
  options: RadialOption[];
  /** Says what is being asked ("Fire-Lit Thicket · mana 2 of 2"); shown above the options. */
  caption?: string;
  /** Drawn under the caption (the picks so far of a one-colour-per-mana choice); never clickable. */
  captionExtra?: ReactNode;
  /** How many rows of slots `captionExtra` wraps to (1 when unset); the caption reserves room for them. */
  captionExtraRows?: number;
}

/** What a provider or source offers for a card: just options, or options with the caption of the first step. */
export type RadialOffer = RadialOption[] | RadialStep;

/** What a commit hands back: nothing (it is done), or the next step. */
export type RadialCommitResult = RadialStep | void;

/**
 * The play area the menu must stay inside (the battlefield region, not the hand tray or the turn bar), in viewport
 * pixels. Null, or a rect with no area, means "unknown": the window is used instead.
 */
export type RadialBoundsGetter = () => RadialRect | null;

/**
 * What a card offers in the radial menu. Null (or an empty list) means the card has no radial menu,
 * and `open` then does nothing. Lands are the first provider; activated abilities come later.
 */
export type RadialOptionsProvider<TCard> = (card: TCard) => RadialOffer | null;

/** Optional extras for `open`. */
export interface RadialOpenOptions {
  /**
   * Where the gesture started (the press point). Nothing is picked until the pointer has moved out of
   * the dead zone around it. Defaults to the anchor centre.
   */
  pointer?: RadialPoint;
  /** Open on this step instead of what the provider offers (a click on a card whose only option asks more). */
  initial?: RadialStep;
  /**
   * Move keyboard focus to the menu so arrows, Enter and Escape work there (default true). A mode that
   * opens inside pointerdown should expect the browser's mousedown focus change to take focus straight
   * back to the card; the menu stays open (pointer driven) and simply does not hand focus back on close.
   */
  takeFocus?: boolean;
  /**
   * A required answer (a question the server asked): Escape, window blur, outside presses and any other menu's open or
   * cancel leave it showing; only `dismiss` (or a pick) closes it. It never shows a Back button of its own.
   */
  required?: boolean;
  /** A required answer that another menu may still replace; its owner asks it again afterwards. */
  yields?: boolean;
  /** Receives the pick instead of the controller's `onCommit` (a required answer has no gesture source to ask). */
  onPick?: (option: RadialOption) => RadialCommitResult;
}

/** What an earlier step showed, kept so Back can restore it. */
export interface RadialStepFrame {
  allOptions: RadialOption[];
  caption: string | null;
  captionExtra?: ReactNode;
  captionExtraRows?: number;
  page: number;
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
  /** What is being asked on this step, or null. */
  caption: string | null;
  /** See `RadialStep.captionExtra`. */
  captionExtra?: ReactNode;
  /** See `RadialStep.captionExtraRows`. */
  captionExtraRows?: number;
  /** The steps before this one, oldest first; Back pops the last. Empty on the first step. */
  history: RadialStepFrame[];
  /** Where the caption and the Back button go (see `layoutStepChrome`). */
  chrome: RadialStepChrome;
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
  /** Opened as a required answer; see `RadialOpenOptions.required`. */
  required: boolean;
  /** See `RadialOpenOptions.yields`. */
  yields: boolean;
  /** A tap was refused because this required answer is still open: the rest of the board dims to point at it. */
  pointedOut: boolean;
  /** Handles a pick in place of the controller's `onCommit`, or null. */
  onPick: ((option: RadialOption) => RadialCommitResult) | null;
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
  /** Goes back one step (the Back button, Backspace); does nothing on the first step. */
  back: () => void;
  /** Closes without picking anything. A required pop-out ignores it; see `dismiss`. */
  cancel: () => void;
  /**
   * Swaps the options of the first step for `options` once an answer that was awaited arrives (activated abilities).
   * Ignored unless the menu opened as `openId` is still open, so a card that closed, changed or moved on before
   * the answer arrived never gets a late one. If a later step is showing, it is left alone and Back returns to the new
   * first step. No options closes the menu (on the first step).
   */
  replaceOptions: (openId: number, options: RadialOption[]) => void;
  /** Points at the open required answer (the board dims around its card) after a tap it holds back. */
  pointOut: () => void;
  /** Closes whatever is showing, required or not (the question was answered elsewhere). */
  dismiss: () => void;
  /** The session as of now, before React renders it (for gesture listeners reading it between renders). */
  getSession: () => RadialMenuSession<TCard> | null;
}
