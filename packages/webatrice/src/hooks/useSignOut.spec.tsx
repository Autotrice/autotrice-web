import type { ReactNode } from 'react';
import { renderHook } from '@testing-library/react';

import { WebClientContext } from '@cockatrice/datatrice/react';
import { createMockWebClient } from '../__test-utils__/mockWebClient';
import { makeSettings, makeSettingsHook } from './__mocks__/useSettings';
import { useSettings } from './useSettings';
import { LoadingState } from './useSharedStore';
import { useSignOut } from './useSignOut';

vi.mock('./useSettings');

function setup() {
  const webClient = createMockWebClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <WebClientContext value={webClient}>{children}</WebClientContext>
  );
  const { result } = renderHook(() => useSignOut(), { wrapper });
  return { webClient, signOut: result.current };
}

describe('useSignOut (DanFLewis/webatrice#396)', () => {
  test('turns off automatic sign-in, then disconnects', () => {
    const settings = makeSettingsHook({ value: makeSettings({ autoConnect: true }) });
    vi.mocked(useSettings).mockReturnValue(settings);
    const { webClient, signOut } = setup();

    signOut();

    expect(settings.update).toHaveBeenCalledWith({ autoConnect: false });
    expect(webClient.request.authentication.disconnect).toHaveBeenCalledWith();
  });

  test('leaves the settings alone when automatic sign-in is already off or not loaded', () => {
    const off = makeSettingsHook({ value: makeSettings({ autoConnect: false }) });
    vi.mocked(useSettings).mockReturnValue(off);
    setup().signOut();
    expect(off.update).not.toHaveBeenCalled();

    const loading = makeSettingsHook({ status: LoadingState.LOADING });
    vi.mocked(useSettings).mockReturnValue(loading);
    const { webClient, signOut } = setup();
    signOut();
    expect(loading.update).not.toHaveBeenCalled();
    expect(webClient.request.authentication.disconnect).toHaveBeenCalledWith();
  });
});
