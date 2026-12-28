import { useCallback, useEffect, useId, useLayoutEffect, useRef, type KeyboardEvent, type PointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useIsPresent, useReducedMotionConfig } from 'motion/react';
import { cx } from '@app/utils';

import {
  RADIAL_BACK_RADIUS,
  RADIAL_CAPTION_MAX_LINES,
  RADIAL_CAPTION_WIDTH,
  RADIAL_CHIP_HEIGHT,
  RADIAL_CHIP_WIDTH,
} from './radialGeometry';
import type { RadialMenuController, RadialMenuSession } from './radialMenu.types';

export interface RadialMenuProps<TCard> {
  controller: RadialMenuController<TCard>;
  /** Accessible name of the menu, e.g. "Tap for mana". */
  label: string;
  /** Accessible name of the Back button shown from the second step on. */
  backLabel?: string;
}

/** Scale of the highlighted round option. */
const HIGHLIGHT_SCALE = 1.25;

/**
 * Renders the open radial menu: round options on an arc above (or below) the card and text chips in a column beside
 * it, over a dimmed board with the card kept lit, in a portal at `position: fixed` (like PermanentActionBar). The
 * gesture that drives it lives elsewhere; this only shows `controller.session` and offers keyboard and click access
 * to the same lifecycle.
 */
export default function RadialMenu<TCard>({ controller, label, backLabel = 'Back' }: RadialMenuProps<TCard>) {
  const { session } = controller;
  return createPortal(
    <AnimatePresence>
      {session && (
        <RadialMenuPopOut key={session.openId} session={session} controller={controller} label={label} backLabel={backLabel} />
      )}
    </AnimatePresence>,
    document.body,
  );
}

interface RadialMenuPopOutProps<TCard> {
  session: RadialMenuSession<TCard>;
  controller: RadialMenuController<TCard>;
  label: string;
  backLabel: string;
}

function RadialMenuPopOut<TCard>({ session, controller, label, backLabel }: RadialMenuPopOutProps<TCard>) {
  const reduceMotion = useReducedMotionConfig() ?? false;
  // False while the exit animation runs; a closing ring must not act on a menu that opened after it.
  const isPresent = useIsPresent();
  const menuRef = useRef<HTMLDivElement>(null);
  const idPrefix = useId();
  const { layout, options, highlighted, sizing, takeFocus, returnFocus, anchor, chrome } = session;
  const stepCaption = session.caption;
  const transition = reduceMotion ? { duration: 0 } : { type: 'spring' as const, stiffness: 520, damping: 32 };

  // Hand focus back, but only if it is still on this menu (or was dropped to body): a menu that
  // replaced this one, or a click elsewhere, keeps it.
  const restoredRef = useRef(false);
  const restoreFocus = useCallback(() => {
    if (restoredRef.current) {
      return;
    }
    restoredRef.current = true;
    const focused = document.activeElement;
    const focusIsOurs = focused === null || focused === document.body || !!menuRef.current?.contains(focused);
    if (returnFocus && returnFocus.isConnected && focusIsOurs) {
      returnFocus.focus({ preventScroll: true });
    }
  }, [returnFocus]);

  // Take focus so the arrow keys work. Layout effect: its cleanup runs before the node is removed.
  useLayoutEffect(() => {
    if (!takeFocus) {
      return undefined;
    }
    restoredRef.current = false;
    menuRef.current?.focus({ preventScroll: true });
    return restoreFocus;
  }, [takeFocus, restoreFocus]);

  // Closing starts the exit animation; give focus back now rather than when it ends.
  useEffect(() => {
    if (!isPresent && takeFocus) {
      restoreFocus();
    }
  }, [isPresent, takeFocus, restoreFocus]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!isPresent) {
      return;
    }
    switch (event.key) {
      case 'ArrowRight':
      case 'ArrowDown':
        controller.step(1);
        break;
      case 'ArrowLeft':
      case 'ArrowUp':
        controller.step(-1);
        break;
      case 'Enter':
      case ' ':
        controller.commit();
        break;
      case 'Escape':
        if (session.required) {
          // Ignored here: let it reach the board's Escape layers.
          return;
        }
        controller.cancel();
        break;
      case 'Tab':
        // Focus is leaving for the next control; the keys would no longer reach the menu. Let it go
        // there rather than pulling it back on close.
        restoredRef.current = true;
        controller.cancel();
        return;
      default:
        return;
    }
    event.preventDefault();
    event.stopPropagation();
  };

  const optionId = (index: number) => `${idPrefix}-option-${index}`;
  // An open question leaves the board undimmed until it is used or pointed out.
  const quiet = session.required && !session.pointedOut && highlighted === null;
  const active = highlighted === null ? undefined : options[highlighted];
  // A chip carries its own text; only a round option needs its name spelled out.
  const caption = active && !active.chip
    ? (active.disabled && active.disabledReason ? active.disabledReason : active.label)
    : null;
  const arc = layout.options.filter((option) => option.kind === 'orb');
  const arcTop = Math.min(...arc.map((option) => option.y));
  const arcBottom = Math.max(...arc.map((option) => option.y));
  const arcX = arc.reduce((sum, option) => sum + option.x, 0) / Math.max(arc.length, 1);
  const fade = reduceMotion ? { duration: 0 } : { duration: 0.14 };

  return (
    <motion.div
      ref={menuRef}
      role="menu"
      aria-label={label}
      aria-activedescendant={highlighted === null ? undefined : optionId(highlighted)}
      tabIndex={-1}
      data-testid="radial-menu"
      data-radial-menu=""
      data-arc={arc.length > 0 ? (layout.arcAbove ? 'above' : 'below') : undefined}
      data-chips={layout.chipSide === null ? undefined : (layout.chipSide === 1 ? 'right' : 'left')}
      aria-hidden={isPresent ? undefined : true}
      inert={!isPresent}
      onKeyDown={onKeyDown}
      onContextMenu={(event) => event.preventDefault()}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={fade}
      // Above the hover zoom (z-1400): both can show, the menu on top (#688).
      className="pointer-events-none fixed inset-0 z-[1450] outline-none"
    >
      {/* Dims the whole board except the card: one box at the card rect whose shadow covers the viewport. A required
          answer dims only while it is being used (an option highlighted) or pointed out, so play goes on around it. */}
      <div
        aria-hidden="true"
        data-testid="radial-menu-dim"
        data-dimming={quiet ? 'false' : 'true'}
        className="absolute rounded-md ring-2 ring-accent"
        style={{
          left: anchor.left - 2,
          top: anchor.top - 2,
          width: anchor.width + 4,
          height: anchor.height + 4,
          boxShadow: quiet ? undefined : '0 0 0 200vmax rgba(4, 6, 12, 0.62)',
        }}
      />

      {caption && (
        <div
          aria-hidden="true"
          className={cx(
            'absolute max-w-56 -translate-x-1/2 truncate rounded-md border border-border-strong',
            'bg-bg-surface px-2 py-0.5 text-xs text-text-primary',
            layout.arcAbove && '-translate-y-full',
          )}
          style={{
            left: arcX,
            top: layout.arcAbove ? arcTop - sizing.orbRadius - 12 : arcBottom + sizing.orbRadius + 12,
          }}
        >
          {caption}
        </div>
      )}

      {stepCaption && chrome.caption && (
        <div
          data-testid="radial-menu-step-caption"
          className={cx(
            'absolute -translate-x-1/2 rounded-md border border-accent/60',
            'bg-bg-surface px-2.5 py-1 text-center text-xs font-semibold text-text-primary shadow-glow',
            !chrome.caption.below && '-translate-y-full',
          )}
          data-caption-placement={chrome.caption.below ? 'below' : 'above'}
          style={{
            left: chrome.caption.x,
            top: chrome.caption.below ? chrome.caption.top : chrome.caption.bottom,
            maxWidth: RADIAL_CAPTION_WIDTH,
          }}
        >
          {/* Wraps to two lines, then is cut: the geometry reserves room for that many. */}
          <span
            className="block break-words"
            style={{ display: '-webkit-box', WebkitBoxOrient: 'vertical', WebkitLineClamp: RADIAL_CAPTION_MAX_LINES, overflow: 'hidden' }}
          >
            {stepCaption}
          </span>
          {session.captionExtra}
        </div>
      )}

      {chrome.back && (
        <button
          type="button"
          aria-label={backLabel}
          title={backLabel}
          data-testid="radial-menu-back"
          data-side={chrome.backSide === 1 ? 'right' : 'left'}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={isPresent ? () => controller.back() : undefined}
          style={{
            position: 'absolute',
            left: chrome.back.x - RADIAL_BACK_RADIUS,
            top: chrome.back.y - RADIAL_BACK_RADIUS,
            width: RADIAL_BACK_RADIUS * 2,
            height: RADIAL_BACK_RADIUS * 2,
          }}
          className={cx(
            isPresent ? 'pointer-events-auto' : 'pointer-events-none',
            'flex cursor-pointer items-center justify-center rounded-full border-2 border-border-strong bg-bg-surface',
            'text-text-primary shadow-glow board-motion transition-colors hover:border-accent hover:bg-bg-elevated',
          )}
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            width="18"
            height="18"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M15 5 8 12l7 7" />
          </svg>
        </button>
      )}

      {options.map((option, index) => {
        const place = layout.options[index];
        const isActive = index === highlighted;
        const reason = option.disabled && option.disabledReason ? option.disabledReason : null;
        const isChip = place.kind === 'chip';
        const common = {
          id: optionId(index),
          'aria-label': reason ? `${option.label} (${reason})` : option.label,
          'aria-disabled': option.disabled || undefined,
          'aria-keyshortcuts': option.keyShortcut,
          'data-highlighted': isActive || undefined,
          'data-dimmed': option.dimmed || undefined,
          'data-chip': isChip || undefined,
          title: reason ?? option.label,
          onPointerDown: (event: PointerEvent<HTMLDivElement>) => event.stopPropagation(),
          onPointerEnter: isPresent ? () => controller.highlight(index) : undefined,
          onPointerLeave: isPresent && session.required ? () => controller.highlight(null) : undefined,
          onClick: isPresent ? () => {
            controller.highlight(index);
            controller.commit();
          } : undefined,
          transition,
        };
        if (!isChip) {
          return (
            <motion.div
              key={option.id}
              {...common}
              role="menuitem"
              // Each option travels out from the card.
              initial={reduceMotion ? false : { x: (layout.center.x - place.x) * 0.6, y: (layout.center.y - place.y) * 0.6, scale: 0.7 }}
              animate={{ x: 0, y: 0, scale: isActive ? HIGHLIGHT_SCALE : 1 }}
              style={{
                position: 'absolute',
                left: place.x - sizing.orbRadius,
                top: place.y - sizing.orbRadius,
                width: sizing.orbRadius * 2,
                height: sizing.orbRadius * 2,
              }}
              className={cx(
                isPresent ? 'pointer-events-auto' : 'pointer-events-none',
                'flex cursor-pointer items-center justify-center rounded-full border-2 bg-bg-surface shadow-glow',
                'board-motion transition-colors',
                isActive ? 'border-accent bg-bg-elevated' : 'border-border-strong',
                option.disabled && 'cursor-not-allowed opacity-50',
                option.dimmed && !option.disabled && !isActive && 'opacity-40',
              )}
            >
              {option.icon}
            </motion.div>
          );
        }
        // A chip hugs the card side of its box: it is as wide as its text needs, up to the full box.
        const nearEdge = place.x - (place.side ?? 1) * (place.halfWidth ?? RADIAL_CHIP_WIDTH / 2);
        return (
          <motion.div
            key={option.id}
            {...common}
            role="menuitem"
            initial={reduceMotion ? false : { x: (layout.center.x - place.x) * 0.3, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            style={{
              position: 'absolute',
              top: place.y - RADIAL_CHIP_HEIGHT / 2,
              ...(place.side === -1
                ? { right: `calc(100% - ${nearEdge}px)` }
                : { left: nearEdge }),
              width: 'max-content',
              maxWidth: RADIAL_CHIP_WIDTH,
              minHeight: RADIAL_CHIP_HEIGHT,
              zIndex: isActive ? 1 : 0,
            }}
            className={cx(
              isPresent ? 'pointer-events-auto' : 'pointer-events-none',
              'flex cursor-pointer items-center gap-2 rounded-lg border-2 bg-bg-surface px-2 py-1 text-left',
              'board-motion transition-colors',
              isActive ? 'border-accent bg-bg-elevated' : 'border-border-strong',
              option.disabled && 'cursor-not-allowed opacity-50',
              option.dimmed && !option.disabled && !isActive && 'opacity-40',
            )}
          >
            {option.icon && <span className="flex shrink-0 items-center">{option.icon}</span>}
            <span
              data-testid="radial-menu-chip-text"
              className="min-w-0 flex-1 break-words text-xs text-text-primary"
              // One line at rest; the highlighted chip shows all of its text.
              style={isActive ? undefined : {
                display: '-webkit-box',
                WebkitBoxOrient: 'vertical',
                WebkitLineClamp: 1,
                overflow: 'hidden',
              }}
            >
              {reason ?? option.text ?? option.label}
            </span>
          </motion.div>
        );
      })}
    </motion.div>
  );
}
