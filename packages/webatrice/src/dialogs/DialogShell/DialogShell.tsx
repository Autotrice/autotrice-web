import { useCallback, useId, useLayoutEffect, useRef, type MutableRefObject, type ReactNode, type Ref } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { X } from 'lucide-react';

import { useAnimationPreference, useDialogFocus, useDialogReturnFocus, type ReturnFocusTo } from '@app/hooks';
import { dialogEnter } from '../../services/motion/screenMotion';

/**
 * Width caps by size. The panel is `w-full` up to its cap, so on a phone or a portrait tablet it
 * fills the screen (less the layer's padding), and on a desktop it stops at the cap and the
 * content fills the panel. Content must not set its own fixed width: a fixed-width body inside a
 * wider panel leaves an empty strip at the panel's edge (#629).
 */
export const DIALOG_SIZES = {
  sm: 'max-w-sm', // 384px: one or two fields, a short choice
  md: 'max-w-md', // 448px: single-column forms (sign-in, password reset)
  lg: 'max-w-xl', // 576px: longer forms and text
  xl: 'max-w-3xl', // 768px: two-column forms, logs and tables
} as const;

export type DialogSize = keyof typeof DIALOG_SIZES;

export interface DialogShellProps {
  isOpen: boolean;
  handleClose?: () => void;
  title: string;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  className?: string;
  contentClassName?: string;
  /** Width cap; see DIALOG_SIZES. Defaults to `md`. */
  size?: DialogSize;
  /** A Tailwind max-width class for a cap the sizes don't cover, e.g. "max-w-4xl". Overrides
   *  `size`. Typed as a `max-w-` class so a bare size such as "xl", which is no Tailwind class
   *  and leaves the panel at full window width, doesn't compile (57ca2591). */
  maxWidth?: `max-w-${string}`;
  returnFocusTo?: ReturnFocusTo;
  /** The dialog panel, for a caller that sizes it (e.g. a stored size for a user-resizable dialog). */
  panelRef?: Ref<HTMLDivElement>;
  /** A resize grip for the panel's bottom-right corner (the game's PanelResizeHandle); the footer keeps clear of
   *  it on a touch screen. */
  resizeHandle?: ReactNode;
}

const DialogShell = ({
  isOpen,
  handleClose,
  title,
  description,
  children,
  footer,
  className,
  contentClassName,
  size = 'md',
  maxWidth,
  returnFocusTo,
  panelRef,
  resizeHandle,
}: DialogShellProps) => {
  const { t } = useTranslation();
  const titleId = useId();
  const descriptionId = useId();
  const inheritedReturnFocusTo = useDialogReturnFocus();
  const { getDialogProps } = useDialogFocus({
    isOpen,
    isolate: true,
    onEscape: handleClose,
    returnFocusTo: returnFocusTo ?? inheritedReturnFocusTo,
  });

  const focusRef = getDialogProps().ref;
  const dialogRef = useCallback((el: HTMLDivElement | null) => {
    focusRef(el);
    if (typeof panelRef === 'function') {
      panelRef(el);
    } else if (panelRef) {
      (panelRef as MutableRefObject<HTMLDivElement | null>).current = el;
    }
  }, [focusRef, panelRef]);

  const layerRef = useRef<HTMLDivElement>(null);
  const animate = useAnimationPreference('screenAnimation');
  useLayoutEffect(() => {
    const layer = layerRef.current;
    if (isOpen && animate && layer) {
      dialogEnter(layer.querySelector('[data-dialog-backdrop]'), layer.querySelector('[role="dialog"]'));
    }
    // Only on opening: a setting change while the dialog is open plays nothing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  if (!isOpen) {
    return null;
  }

  return createPortal(
    <div
      ref={layerRef}
      data-modal-layer
      className="fixed inset-0 z-[1300] flex items-center justify-center p-4"
      onSubmit={(e) => e.stopPropagation()}
    >
      <div
        data-dialog-backdrop
        className="absolute inset-0 bg-black/60 backdrop-blur-[2px]"
        onClick={handleClose}
      />
      <div
        {...getDialogProps()}
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
        className={[
          'relative z-10 w-full max-h-[90vh] flex flex-col overflow-hidden focus:outline-none',
          'rounded-xl bg-bg-surface border border-border-subtle shadow-glow',
          maxWidth ?? DIALOG_SIZES[size],
          className ?? '',
        ].join(' ')}
      >
        <header className="shrink-0 flex items-start justify-between gap-3 px-5 py-4 border-b border-border-subtle">
          <div className="min-w-0">
            <h2 id={titleId} className="font-modern text-lg font-semibold text-text-primary">{title}</h2>
            {description && (
              <p id={descriptionId} className="mt-1 text-xs text-text-secondary">{description}</p>
            )}
          </div>
          {handleClose && (
            <button
              type="button"
              onClick={handleClose}
              className="p-1 rounded text-text-muted hover:text-text-primary hover:bg-bg-elevated transition-colors"
              title={t('Common.action.close')}
              aria-label={t('Common.action.close')}
            >
              <X size={16} />
            </button>
          )}
        </header>
        <div
          data-dialog-content
          className={[
            'flex-1 min-h-0 overflow-y-auto px-5 py-4 text-sm text-text-secondary',
            contentClassName ?? '',
          ].join(' ')}
        >
          {children}
        </div>
        {footer && (
          <footer
            className={[
              'shrink-0 flex items-center justify-end gap-2 px-5 py-3 border-t border-border-subtle',
              resizeHandle ? 'coarse:pr-12' : '',
            ].join(' ')}
          >
            {footer}
          </footer>
        )}
        {resizeHandle}
      </div>
    </div>,
    document.body,
  );
};

export default DialogShell;
