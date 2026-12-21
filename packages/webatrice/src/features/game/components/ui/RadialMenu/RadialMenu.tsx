import { useCallback, useEffect, useId, useLayoutEffect, useRef, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useIsPresent, useReducedMotionConfig } from 'motion/react';
import { cx } from '@app/utils';

import { GAME_FOCUS_RING } from '../focusRing';
import { DEFAULT_RADIAL_SIZING, type RadialSizing } from './radialGeometry';
import type { RadialMenuController, RadialMenuSession } from './radialMenu.types';

export interface RadialMenuProps<TCard> {
  controller: RadialMenuController<TCard>;
  /** Accessible name of the menu, e.g. "Tap for mana". */
  label: string;
  /** Must match the sizing given to `useRadialMenu`. */
  sizing?: RadialSizing;
}

/** Scale of the highlighted orb. */
const HIGHLIGHT_SCALE = 1.25;

/**
 * Renders the open radial menu: orbs on a ring around the card, each linked to the centre, in a
 * portal at `position: fixed` (like PermanentActionBar). The gesture that drives it lives elsewhere;
 * this only shows `controller.session` and offers keyboard and click access to the same lifecycle.
 */
export default function RadialMenu<TCard>({ controller, label, sizing = DEFAULT_RADIAL_SIZING }: RadialMenuProps<TCard>) {
  const { session } = controller;
  return createPortal(
    <AnimatePresence>
      {session && (
        <RadialMenuRing
          key={session.openId}
          session={session}
          controller={controller}
          label={label}
          sizing={sizing}
        />
      )}
    </AnimatePresence>,
    document.body,
  );
}

interface RadialMenuRingProps<TCard> {
  session: RadialMenuSession<TCard>;
  controller: RadialMenuController<TCard>;
  label: string;
  sizing: RadialSizing;
}

function RadialMenuRing<TCard>({ session, controller, label, sizing }: RadialMenuRingProps<TCard>) {
  const reduceMotion = useReducedMotionConfig() ?? false;
  const menuRef = useRef<HTMLDivElement>(null);
  const idPrefix = useId();
  const { layout, options, highlighted } = session;
  const extent = layout.radius + sizing.orbRadius;
  const size = extent * 2;
  const transition = reduceMotion ? { duration: 0 } : { type: 'spring' as const, stiffness: 520, damping: 32 };

  const isPresent = useIsPresent();
  const previousFocusRef = useRef<HTMLElement | null>(null);

  // Hand focus back to where it was, but only if it is still on the menu (or was dropped to body).
  const restoreFocus = useCallback(() => {
    const previous = previousFocusRef.current;
    previousFocusRef.current = null;
    const focused = document.activeElement;
    const focusIsOurs = focused === null || focused === document.body || !!menuRef.current?.contains(focused);
    if (previous && previous.isConnected && focusIsOurs) {
      previous.focus({ preventScroll: true });
    }
  }, []);

  // Take focus so the arrow keys work. Layout effect: its cleanup runs before the node is removed.
  useLayoutEffect(() => {
    previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    menuRef.current?.focus({ preventScroll: true });
    return restoreFocus;
  }, [restoreFocus]);

  // Closing starts the exit animation; give focus back now rather than when it ends.
  useEffect(() => {
    if (!isPresent) {
      restoreFocus();
    }
  }, [isPresent, restoreFocus]);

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
        controller.cancel();
        break;
      default:
        return;
    }
    event.preventDefault();
    event.stopPropagation();
  };

  const orbId = (index: number) => `${idPrefix}-orb-${index}`;
  const active = highlighted === null ? undefined : options[highlighted];
  const caption = active ? (active.disabled && active.disabledReason ? active.disabledReason : active.label) : null;

  return (
    <motion.div
      ref={menuRef}
      role="menu"
      aria-label={label}
      aria-activedescendant={highlighted === null ? undefined : orbId(highlighted)}
      tabIndex={-1}
      data-testid="radial-menu"
      onKeyDown={onKeyDown}
      onPointerDown={(event) => event.stopPropagation()}
      onContextMenu={(event) => event.preventDefault()}
      initial={{ opacity: 0, scale: reduceMotion ? 1 : 0.6 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: reduceMotion ? 1 : 0.6 }}
      transition={transition}
      style={{
        position: 'fixed',
        left: layout.center.x - extent,
        top: layout.center.y - extent,
        width: size,
        height: size,
      }}
      className="pointer-events-none z-[370] outline-none"
    >
      <svg width={size} height={size} className="absolute inset-0 overflow-visible" aria-hidden="true">
        {layout.orbs.map((orb, index) => {
          const isActive = index === highlighted;
          return (
            <line
              key={options[index].id}
              data-testid="radial-menu-link"
              data-active={isActive || undefined}
              x1={extent}
              y1={extent}
              x2={orb.x - layout.center.x + extent}
              y2={orb.y - layout.center.y + extent}
              strokeWidth={isActive ? 3 : 2}
              strokeLinecap="round"
              className="stroke-accent board-motion transition-[stroke-opacity,stroke-width]"
              strokeOpacity={isActive ? 1 : 0.3}
            />
          );
        })}
      </svg>

      {caption && (
        <div
          aria-hidden="true"
          className={cx(
            'absolute max-w-40 -translate-x-1/2 -translate-y-1/2 truncate rounded-md border border-border-strong',
            'bg-bg-surface/95 px-2 py-0.5 text-xs text-text-primary shadow-glow',
          )}
          style={{ left: extent, top: extent }}
        >
          {caption}
        </div>
      )}

      {options.map((option, index) => {
        const orb = layout.orbs[index];
        const isActive = index === highlighted;
        return (
          <motion.div
            key={option.id}
            id={orbId(index)}
            role="menuitem"
            aria-label={option.disabled && option.disabledReason ? `${option.label} (${option.disabledReason})` : option.label}
            aria-disabled={option.disabled || undefined}
            data-highlighted={isActive || undefined}
            title={option.disabled && option.disabledReason ? option.disabledReason : option.label}
            // A closing ring must not act on a menu that opened after it.
            onPointerEnter={isPresent ? () => controller.highlight(index) : undefined}
            onClick={isPresent ? () => {
              controller.highlight(index);
              controller.commit();
            } : undefined}
            animate={{ scale: isActive ? HIGHLIGHT_SCALE : 1 }}
            transition={transition}
            style={{
              position: 'absolute',
              left: orb.x - layout.center.x + extent - sizing.orbRadius,
              top: orb.y - layout.center.y + extent - sizing.orbRadius,
              width: sizing.orbRadius * 2,
              height: sizing.orbRadius * 2,
            }}
            className={cx(
              isPresent ? 'pointer-events-auto' : 'pointer-events-none',
              'flex cursor-pointer items-center justify-center rounded-full border-2',
              'bg-bg-surface shadow-glow board-motion transition-colors',
              isActive ? 'border-accent' : 'border-border-strong',
              option.disabled && 'cursor-not-allowed opacity-50',
              GAME_FOCUS_RING,
            )}
          >
            {option.icon}
          </motion.div>
        );
      })}
    </motion.div>
  );
}
