import { useState } from 'react';
import { act, fireEvent, screen, within } from '@testing-library/react';

import { server } from '@autotrice/data';
import { WebsocketTypes } from '@autotrice/sockatrice/types';

import { connectedState, disconnectedState, renderWithProviders } from '../../__test-utils__';
import { testI18n } from '../../__test-utils__/renderWithProviders';
import { getPreferencesSnapshot, getSettings, settingsStore } from '../../hooks/useSettings';
import StartupTips, { STARTUP_TIPS_SHOWN_KEY, StartupTipsHost } from './StartupTips';
import tipsText from './StartupTips.i18n.json';

beforeEach(() => {
  testI18n.addResourceBundle('en-US', 'translation', tipsText, true, true);
});

describe('StartupTips', () => {
  function OpenerHarness() {
    const [open, setOpen] = useState(false);
    return (
      <>
        <button type="button" onClick={() => setOpen(true)}>open tips</button>
        <StartupTips isOpen={open} onDismiss={() => setOpen(false)} onDontShowAgain={vi.fn()} />
      </>
    );
  }

  it('lists the three tips under a labelled heading', () => {
    renderWithProviders(<StartupTips isOpen onDismiss={vi.fn()} onDontShowAgain={vi.fn()} />);

    const dialog = screen.getByRole('dialog', { name: tipsText.StartupTips.title });
    expect(within(dialog).getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      tipsText.StartupTips.tip.contextMenu,
      tipsText.StartupTips.tip.dragCard,
      tipsText.StartupTips.tip.shortcuts,
    ]);
    expect(within(dialog).getByRole('button', { name: tipsText.StartupTips.action.gotIt })).toHaveFocus();
  });

  it('closes on Escape and returns focus to the opener', () => {
    renderWithProviders(<OpenerHarness />);
    const opener = screen.getByRole('button', { name: 'open tips' });
    opener.focus();
    fireEvent.click(opener);
    expect(screen.getByRole('button', { name: tipsText.StartupTips.action.gotIt })).toHaveFocus();

    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });
});

describe('StartupTipsHost', () => {
  beforeEach(async () => {
    sessionStorage.clear();
    settingsStore.reset();
    await getSettings();
  });

  const signedIn = { preloadedState: connectedState };

  it('hides on Got it without writing the preference', () => {
    renderWithProviders(<StartupTipsHost boardRoute={false} />, signedIn);

    fireEvent.click(screen.getByRole('button', { name: tipsText.StartupTips.action.gotIt }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(getPreferencesSnapshot().showStartupTips).toBe(true);
  });

  it('writes the preference off on Don\'t show again', async () => {
    renderWithProviders(<StartupTipsHost boardRoute={false} />, signedIn);

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: tipsText.StartupTips.action.dontShowAgain }));
    });

    expect(getPreferencesSnapshot().showStartupTips).toBe(false);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('stays off a board route', () => {
    renderWithProviders(<StartupTipsHost boardRoute />, signedIn);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('waits for sign-in, then shows them', () => {
    const { store } = renderWithProviders(<StartupTipsHost boardRoute={false} />, { preloadedState: disconnectedState });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    act(() => {
      store.dispatch(server.Actions.updateStatus({ status: { state: WebsocketTypes.StatusEnum.LOGGED_IN, description: null } }));
    });

    expect(screen.getByRole('dialog', { name: tipsText.StartupTips.title })).toBeInTheDocument();
  });

  it('shows them again after a reload until they are dismissed in this tab', () => {
    const first = renderWithProviders(<StartupTipsHost boardRoute={false} />, signedIn);
    expect(sessionStorage.getItem(STARTUP_TIPS_SHOWN_KEY)).toBeNull();
    first.unmount();

    const second = renderWithProviders(<StartupTipsHost boardRoute={false} />, signedIn);
    fireEvent.click(screen.getByRole('button', { name: tipsText.StartupTips.action.gotIt }));
    expect(sessionStorage.getItem(STARTUP_TIPS_SHOWN_KEY)).not.toBeNull();
    second.unmount();

    renderWithProviders(<StartupTipsHost boardRoute={false} />, signedIn);

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('comes back after a game screen that hid them', () => {
    const { rerender } = renderWithProviders(<StartupTipsHost boardRoute />, signedIn);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    rerender(<StartupTipsHost boardRoute={false} />);

    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('still shows them when the tab storage is blocked', () => {
    const getItem = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    try {
      renderWithProviders(<StartupTipsHost boardRoute={false} />, signedIn);
      expect(screen.getByRole('dialog')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: tipsText.StartupTips.action.gotIt }));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    } finally {
      getItem.mockRestore();
      setItem.mockRestore();
    }
  });
});
