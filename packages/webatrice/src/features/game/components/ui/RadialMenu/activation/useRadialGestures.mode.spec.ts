import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { SettingDTO } from '@app/services';
import { APP_USER } from '@app/types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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
  // The stored row. The suite's Dexie is a stub that keeps nothing, so the reload tests need one that does; it copies
  // on the way in and out, as IndexedDB does.
  let row: Partial<SettingDTO> | undefined;

  beforeEach(() => {
    row = undefined;
    vi.spyOn(SettingDTO, 'get').mockImplementation((async () =>
      row && Object.assign(new SettingDTO(APP_USER), structuredClone(row))) as unknown as typeof SettingDTO.get);
    vi.spyOn(SettingDTO.prototype, 'save').mockImplementation((async function save(this: SettingDTO) {
      row = structuredClone({ ...this });
    }) as unknown as SettingDTO['save']);
    settingsStore.reset();
  });

  afterEach(() => {
    cleanup();
    settingsStore.reset();
    vi.restoreAllMocks();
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
    expect(row?.radialActivationMode).toBe('hover');

    // A reload: the store reads the row back from storage.
    settingsStore.reset();
    expect(getPreferencesSnapshot().radialActivationMode).toBe('leftClick');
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

  it('applies a mode picked before the settings have loaded, and saves it over the stored one once they have', async () => {
    row = Object.assign(new SettingDTO(APP_USER), { radialActivationMode: 'hover' });
    const { result } = renderGestures();
    act(() => {
      result.current.setMode('rightDrag');
    });
    expect(result.current.mode).toBe('rightDrag');
    await loadSettings();
    await waitFor(() => expect(row?.radialActivationMode).toBe('rightDrag'));
    expect(result.current.mode).toBe('rightDrag');
  });
});
