import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { vi } from 'vitest';

const hoisted = vi.hoisted(() => ({
  prepareIconFromFile: vi.fn(),
}));

vi.mock('@app/services', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@app/services')>()),
  prepareIconFromFile: hoisted.prepareIconFromFile,
}));

import { getPreferencesSnapshot, getSettings, settingsStore } from '@app/hooks';
import { resetAppIconStoreForTests, setServerDefaultIcon, setUserCustomIcon } from '@app/services';

import { renderWithProviders } from '../../../__test-utils__';
import CustomIconEditor from './CustomIconEditor';

async function renderEditor() {
  const view = renderWithProviders(<CustomIconEditor id="customIcon" labelId="app-icon-label" disabled={false} />);
  await act(async () => {
    await getSettings();
  });
  return view;
}

describe('CustomIconEditor', () => {
  beforeEach(() => {
    settingsStore.reset();
    resetAppIconStoreForTests();
    hoisted.prepareIconFromFile.mockReset();
  });

  it('saves URL and uploaded PNG overrides to settings and resets to default', async () => {
    await renderEditor();
    expect(screen.getByText('SettingsAppearance.appIcon.source.builtin')).toBeInTheDocument();

    fireEvent.change(screen.getByRole('textbox', { name: 'IconPicker.urlLabel' }), {
      target: { value: 'https://example.com/user-icon.png' },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'IconPicker.applyUrl' }));
    });
    expect(getPreferencesSnapshot().customIcon).toBe('https://example.com/user-icon.png');

    hoisted.prepareIconFromFile.mockResolvedValueOnce({
      ok: true,
      dataUrl: 'data:image/png;base64,AQI=',
      pngBytes: new Uint8Array([1, 2]),
    });
    const fileInput = screen.getByLabelText('IconPicker.uploadInputLabel') as HTMLInputElement;
    fireEvent.change(fileInput, {
      target: { files: [new File([new Uint8Array([1])], 'custom.png', { type: 'image/png' })] },
    });
    await waitFor(() => {
      expect(getPreferencesSnapshot().customIcon).toBe('data:image/png;base64,AQI=');
    });

    act(() => {
      setServerDefaultIcon('https://server.example/default.png');
      setUserCustomIcon('data:image/png;base64,AQI=');
    });
    expect(screen.getByText('SettingsAppearance.appIcon.source.user')).toBeInTheDocument();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'SettingsAppearance.appIcon.reset' }));
    });
    expect(getPreferencesSnapshot().customIcon).toBe('');
  });
});
