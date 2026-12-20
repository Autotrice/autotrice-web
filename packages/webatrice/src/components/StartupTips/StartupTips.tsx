import { useId, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';

import { server } from '@autotrice/data';

import { LoadingState, useDialogFocus, usePreference, useSettings } from '@app/hooks';
import { useAppSelector } from '@app/store';

import { Button } from '../ds';

export interface StartupTipsProps {
  isOpen: boolean;
  onDismiss: () => void;
  onDontShowAgain: () => void;
}

const StartupTips = ({ isOpen, onDismiss, onDontShowAgain }: StartupTipsProps) => {
  const { t } = useTranslation();
  const titleId = useId();
  const { getDialogProps } = useDialogFocus({ isOpen, isolate: true, onEscape: onDismiss });

  if (!isOpen) {
    return null;
  }

  return createPortal(
    <div data-modal-layer className="fixed inset-0 z-[1300] flex items-center justify-center p-4">
      <div
        data-dialog-backdrop
        className="absolute inset-0 bg-black/60 backdrop-blur-[2px]"
        onClick={onDismiss}
      />
      <div
        {...getDialogProps()}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={[
          'relative z-10 w-full max-w-sm overflow-hidden rounded-xl border border-border-subtle',
          'bg-bg-surface shadow-glow focus:outline-none',
        ].join(' ')}
      >
        <header className="border-b border-border-subtle px-5 py-4">
          <h2 id={titleId} className="font-modern text-lg font-semibold text-text-primary">
            {t('StartupTips.title')}
          </h2>
        </header>
        <div data-dialog-content className="px-5 py-4">
          <ul className="flex flex-col gap-2.5 text-sm text-text-secondary">
            <li>{t('StartupTips.tip.contextMenu')}</li>
            <li>{t('StartupTips.tip.dragCard')}</li>
            <li>{t('StartupTips.tip.shortcuts')}</li>
          </ul>
        </div>
        <footer className="flex items-center justify-end gap-2 border-t border-border-subtle px-5 py-3">
          <Button variant="quiet" onClick={onDontShowAgain}>
            {t('StartupTips.action.dontShowAgain')}
          </Button>
          <Button variant="primary" data-autofocus onClick={onDismiss}>
            {t('StartupTips.action.gotIt')}
          </Button>
        </footer>
      </div>
    </div>,
    document.body,
  );
};

export interface StartupTipsHostProps {
  /** True on a game or replay screen, where the tips must never cover the board. */
  boardRoute: boolean;
}

/** Set once the tips were dismissed in this tab, so a reload (a new deployment) does not show them again. */
export const STARTUP_TIPS_SHOWN_KEY = 'webatrice.startupTipsShown';

function tabStorage(): Storage | undefined {
  try {
    return typeof window === 'undefined' ? undefined : window.sessionStorage;
  } catch {
    return undefined;
  }
}

// getItem and setItem can throw too (blocked storage); the tips then show once per page load.
function shownInThisTab(): boolean {
  try {
    return tabStorage()?.getItem(STARTUP_TIPS_SHOWN_KEY) != null;
  } catch {
    return false;
  }
}

function markShownInThisTab() {
  try {
    tabStorage()?.setItem(STARTUP_TIPS_SHOWN_KEY, '1');
  } catch {
    /* see shownInThisTab */
  }
}

/**
 * Shows the tips once signed in, until they are dismissed in this browser tab: a reload, such as the one a new
 * deployment brings, does not show them again. Tips hidden by a game screen (a resumed game) come back after it.
 */
export const StartupTipsHost = ({ boardRoute }: StartupTipsHostProps) => {
  const showStartupTips = usePreference('showStartupTips');
  const settings = useSettings();
  const signedIn = useAppSelector(server.Selectors.getIsConnected);
  // Wait for hydration: the default is on, and a flash for someone who turned it off would be wrong.
  const ready = settings.status === LoadingState.READY;
  const [hidden, setHidden] = useState(shownInThisTab);
  const open = ready && showStartupTips && signedIn && !hidden && !boardRoute;

  const dismiss = () => {
    setHidden(true);
    markShownInThisTab();
  };

  const dontShowAgain = () => {
    dismiss();
    void settings.update({ showStartupTips: false });
  };

  return (
    <StartupTips
      isOpen={open}
      onDismiss={dismiss}
      onDontShowAgain={dontShowAgain}
    />
  );
};

export default StartupTips;
