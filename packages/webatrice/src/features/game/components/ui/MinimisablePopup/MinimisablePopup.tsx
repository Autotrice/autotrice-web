import {
  useCallback, useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { Eye } from 'lucide-react';

import { cx } from '@app/utils';

import { registerEscape } from '../../../hooks/escapeStack';
import { GAME_FOCUS_RING } from '../focusRing';

/**
 * Escape priority of an open centre pop-up: just above the card selection (20) and below the card pop-out question
 * (25), the cost panel (30), combat picks (40), arrows, targeting and overlays, so anything the player is actively
 * doing with Escape closes first. Escape only minimises; it never answers or dismisses the prompt.
 */
export const ESCAPE_POPUP = 22;
/** Escape priority of the minimised chip: below the card selection (20), so Escape restores only when nothing else wanted it. */
export const ESCAPE_POPUP_MINIMISED = 10;

export interface PopupMinimise {
  /** Hidden to its chip: by the user, or because a pop-up that needs an answer is open in front of it. */
  minimised: boolean;
  /** Restored by the user while another pop-up is in front of it: it now sits above that one. */
  raised: boolean;
  minimise: () => void;
  restore: () => void;
  /** Attach to the pop-up's dialog element: it takes focus when it opens and again on restore. */
  panelRef: RefObject<HTMLDivElement | null>;
}

export interface PopupMinimiseOptions {
  /**
   * Stacking layer: a higher layer shows in front. A pop-up with an open pop-up of a higher layer in front of
   * it renders as its chip until the user restores it. The user can restore it again, and it then shows above the
   * higher pop-up (`raised`), so a restored lower pop-up can cover a higher one's buttons until minimised. Default 0.
   */
  layer?: number;
  /**
   * False when the pop-up renders nothing (no content to show): it then holds no open-layer registration, so it
   * never forces a lower pop-up to its chip, and registers no Escape handler. Default true.
   */
  enabled?: boolean;
}

// Which pop-ups are mounted and not hidden by the user, with their layer; read by the ones below them.
const openLayers = new Map<string, number>();
const layerListeners = new Set<() => void>();

function setOpenLayer(id: string, layer: number | null) {
  if (layer == null) {
    openLayers.delete(id);
  } else {
    openLayers.set(id, layer);
  }
  layerListeners.forEach((listener) => listener());
}

function subscribeLayers(listener: () => void) {
  layerListeners.add(listener);
  return () => {
    layerListeners.delete(listener);
  };
}

function hasOpenAbove(layer: number): boolean {
  for (const other of openLayers.values()) {
    if (other > layer) {
      return true;
    }
  }
  return false;
}

// Set when the user minimises a pop-up that held focus: the chip it renders next takes that focus.
let chipFocusRequested = false;

const TEXT_ENTRY = 'input, textarea, [contenteditable=""], [contenteditable="true"]';

/** Focus the pop-up, unless the player is typing somewhere else (chat) or focus is already inside it. */
function focusPanel(panel: HTMLElement | null, force: boolean) {
  if (!panel) {
    return;
  }
  const active = document.activeElement;
  if (!force && active instanceof Element && (panel.contains(active) || active.matches(TEXT_ENTRY))) {
    return;
  }
  panel.focus();
}

/**
 * Local-only minimise state shared by the game's centre pop-ups (server prompt, dig reveal). The pop-up itself
 * stays derived from the store; this only remembers that the player asked to see the board. `resetKey` names
 * the pop-up's current content: a new prompt or reveal has a new key and so opens again.
 */
export function usePopupMinimise(resetKey: string | number, { layer = 0, enabled = true }: PopupMinimiseOptions = {}): PopupMinimise {
  const id = useId();
  const [minimisedKey, setMinimisedKey] = useState<string | number | null>(null);
  const [raisedKey, setRaisedKey] = useState<string | number | null>(null);
  const userMinimised = minimisedKey === resetKey;
  const covered = useSyncExternalStore(subscribeLayers, () => hasOpenAbove(layer), () => false);
  const raised = covered && raisedKey === resetKey;
  const minimised = userMinimised || (covered && !raised);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const forceFocus = useRef(false);

  useLayoutEffect(() => {
    setOpenLayer(id, userMinimised || !enabled ? null : layer);
    return () => setOpenLayer(id, null);
  }, [id, layer, userMinimised, enabled]);

  const minimise = useCallback(() => {
    const panel = panelRef.current;
    chipFocusRequested = !!panel && panel.contains(document.activeElement);
    setMinimisedKey(resetKey);
  }, [resetKey]);
  const restore = useCallback(() => {
    forceFocus.current = true;
    setMinimisedKey(null);
    setRaisedKey(resetKey);
  }, [resetKey]);

  // A pop-up with nothing to show forgets that the player hid it, so its next content opens in front.
  useEffect(() => {
    if (!enabled) {
      setMinimisedKey(null);
      setRaisedKey(null);
    }
  }, [enabled]);

  // Escape minimises the front-most pop-up first: a raised one, then the higher layer.
  useEffect(() => {
    if (!enabled) {
      return undefined;
    }
    // Chips: the highest layer restores first (small offset, so every chip stays below the card selection at 20).
    return registerEscape(
      minimised ? ESCAPE_POPUP_MINIMISED + layer * 0.01 : ESCAPE_POPUP + layer * 0.1 + (raised ? 0.5 : 0),
      () => {
        if (minimised) {
          restore();
        } else {
          minimise();
        }
        return true;
      },
    );
  }, [enabled, minimised, raised, layer, minimise, restore]);

  useEffect(() => {
    if (!minimised) {
      focusPanel(panelRef.current, forceFocus.current);
      forceFocus.current = false;
    } else {
      chipFocusRequested = false;
    }
  }, [minimised]);

  return { minimised, raised, minimise, restore, panelRef };
}

/** The pop-up header's control that hides it to a chip. */
export function ViewBoardButton({ onClick }: { onClick: () => void }) {
  const { t } = useTranslation();
  return (
    <button
      type="button"
      onClick={onClick}
      title={t('MinimisablePopup.viewBoardHint')}
      className={cx(
        'flex items-center gap-1 rounded px-1.5 py-1 text-xs font-semibold text-text-muted',
        'hover:bg-bg-elevated hover:text-text-primary',
        GAME_FOCUS_RING,
      )}
    >
      <Eye size={14} aria-hidden="true" />
      {t('MinimisablePopup.viewBoard')}
    </button>
  );
}

let chipHost: HTMLDivElement | null = null;

/** One row at the bottom centre of the board that every minimised chip mounts into, so chips sit side by side. */
function getChipHost(): HTMLDivElement {
  if (!chipHost || !chipHost.isConnected) {
    chipHost = document.createElement('div');
    chipHost.setAttribute('data-testid', 'popup-chip-host');
    chipHost.className = 'pointer-events-none fixed inset-x-0 bottom-28 z-[1120] flex flex-wrap justify-center gap-2 px-4';
    document.body.appendChild(chipHost);
  }
  return chipHost;
}

/**
 * The small chip a minimised pop-up leaves near the bottom centre of the board. Clicking it restores the pop-up.
 * `detail` is live status (a countdown, a waiting count) the pop-up wants visible while hidden.
 */
export function MinimisedChip({ title, detail, onRestore }: { title: string; detail?: string; onRestore: () => void }) {
  const { t } = useTranslation();
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    if (chipFocusRequested) {
      chipFocusRequested = false;
      buttonRef.current?.focus();
    }
  }, []);
  return createPortal(
    <button
      type="button"
      ref={buttonRef}
      data-testid="popup-minimised-chip"
      aria-label={t('MinimisablePopup.restoreLabel', { title })}
      onClick={onRestore}
      onPointerDown={(e) => e.stopPropagation()}
      className={cx(
        'pointer-events-auto flex max-w-full items-center gap-2 rounded-ui-md border border-accent',
        'bg-bg-surface px-3 py-1.5 text-xs font-semibold text-text-primary shadow-glow hover:bg-bg-elevated',
        GAME_FOCUS_RING,
      )}
    >
      <span className="truncate">{title}</span>
      {detail && <span className="shrink-0 tabular-nums text-text-muted" data-testid="popup-chip-detail">{detail}</span>}
      <span className="shrink-0 text-accent">{t('MinimisablePopup.restore')}</span>
    </button>,
    getChipHost(),
  );
}
