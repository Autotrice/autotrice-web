import { act, renderHook, waitFor } from '@testing-library/react';
import { SettingDTO } from '@app/services';
import { APP_USER } from '@app/types';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { getPreferencesSnapshot, getSettings, savePreferences, settingsStore } from '../../../../../../hooks/useSettings';
import { RADIAL_ACTIVATION_MODES } from './radialModes';
import { useRadialGestures } from './useRadialGestures';

// The activation mode is a saved preference (#711): Settings and the in-game Debug toggle read and write the same value.
function renderGestures() {
  return renderHook(() => useRadialGestures({
    enabled: true,
    closeBigPreview: () => {},
    cancelPointerPresses: () => {},
    moreLabel: 'More',
  }));
}

async function loadSettings() {
  await act(async () => {
    await getSettings();
  });
}

describe('useRadialGestures: the saved activation mode', () => {
  beforeEach(async () => {
    // Start every test from a stored row with the default, whatever an earlier test saved.
    settingsStore.reset();
    await getSettings();
    await savePreferences({ radialActivationMode: 'leftClick' });
    settingsStore.reset();
  });

  afterEach(() => {
    settingsStore.reset();
  });

  it('is left-click by default, before and after the settings load', async () => {
    const { result } = renderGestures();
    expect(result.current.mode).toBe('leftClick');
    await loadSettings();
    expect(getPreferencesSnapshot().radialActivationMode).toBe('leftClick');
    expect(result.current.mode).toBe('leftClick');
  });

  it.each(RADIAL_ACTIVATION_MODES)('follows the saved preference when Settings switch it to %s', async (mode) => {
    await loadSettings();
    const { result } = renderGestures();
    await act(async () => {
      await savePreferences({ radialActivationMode: mode });
    });
    expect(result.current.mode).toBe(mode);
  });

  it('saves a mode picked in game, so it survives a reload', async () => {
    await loadSettings();
    const first = renderGestures();
    await act(async () => {
      first.result.current.setMode('hover');
    });
    expect(first.result.current.mode).toBe('hover');
    expect(getPreferencesSnapshot().radialActivationMode).toBe('hover');
    first.unmount();
    await waitFor(async () => expect((await SettingDTO.get(APP_USER))?.radialActivationMode).toBe('hover'));

    // A reload: the store reads the row back from storage.
    settingsStore.reset();
    await loadSettings();
    expect(getPreferencesSnapshot().radialActivationMode).toBe('hover');
    expect(renderGestures().result.current.mode).toBe('hover');
  });

  it('a later Settings change wins over a mode picked in game', async () => {
    await loadSettings();
    const { result } = renderGestures();
    await act(async () => {
      result.current.setMode('middleDrag');
    });
    await act(async () => {
      await savePreferences({ radialActivationMode: 'off' });
    });
    expect(result.current.mode).toBe('off');
  });

  it('still applies a mode picked before the settings have loaded', () => {
    const { result } = renderGestures();
    act(() => {
      result.current.setMode('rightDrag');
    });
    expect(result.current.mode).toBe('rightDrag');
  });
});
