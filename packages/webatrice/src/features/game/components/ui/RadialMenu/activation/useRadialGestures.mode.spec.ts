import { act, cleanup, renderHook } from '@testing-library/react';
import { SettingDTO } from '@app/services';
import { APP_USER, RADIAL_ACTIVATION_MODES, type RadialActivationMode } from '@app/types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { getPreferencesSnapshot, getSettings, settingsStore, useSettings } from '../../../../../../hooks/useSettings';
import { useRadialGestures } from './useRadialGestures';

// The activation mode is a saved preference (#711), picked in Settings.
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

/** What the Settings select does. */
async function pickInSettings(mode: RadialActivationMode) {
  const settings = renderHook(() => useSettings());
  await act(async () => {
    await settings.result.current.update({ radialActivationMode: mode });
  });
  settings.unmount();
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
    await pickInSettings(mode);
    expect(result.current.mode).toBe(mode);
  });

  it('keeps the picked mode across a reload', async () => {
    await loadSettings();
    await pickInSettings('middleDrag');
    expect(row?.radialActivationMode).toBe('middleDrag');

    // A reload: the store reads the row back from storage.
    settingsStore.reset();
    expect(getPreferencesSnapshot().radialActivationMode).toBe('leftClick');
    const { result } = renderGestures();
    expect(result.current.mode).toBe('leftClick');
    await loadSettings();
    expect(result.current.mode).toBe('middleDrag');
  });

  it('falls back to left-click for a stored hover, a mode preview builds had', async () => {
    row = Object.assign(new SettingDTO(APP_USER), { radialActivationMode: 'hover' });
    const { result } = renderGestures();
    await loadSettings();
    expect(getPreferencesSnapshot().radialActivationMode).toBe('leftClick');
    expect(result.current.mode).toBe('leftClick');
  });
});
