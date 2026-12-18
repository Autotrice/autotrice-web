import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';

import { getPreferencesSnapshot, getSettings, settingsStore } from '../../../hooks/useSettings';
import CustomSoundTheme from './CustomSoundTheme';

async function renderEditor() {
  await getSettings();
  render(<CustomSoundTheme id="custom-sounds" labelId="custom-sounds-label" disabled={false} />);
}

const fileInput = () => screen.getByLabelText(/SettingsSound\.customSoundTheme\.fileLabel/) as HTMLInputElement;

const wav = (name: string, bytes = new Uint8Array([1, 2, 3])) => new File([bytes], name, { type: 'audio/wav' });

const importFiles = (...files: File[]) => {
  fireEvent.change(fileInput(), { target: { files } });
};

const importedNames = () => Object.keys(getPreferencesSnapshot().customSoundTheme).sort();

describe('CustomSoundTheme', () => {
  beforeEach(() => {
    settingsStore.reset();
  });

  it('saves two valid files and selects the Custom theme', async () => {
    await renderEditor();

    importFiles(wav('tap_card.wav'), wav('chat_mention.wav'));

    await waitFor(() => expect(importedNames()).toEqual(['chat_mention', 'tap_card']));
    const saved = getPreferencesSnapshot().customSoundTheme;
    expect(saved.tap_card).toMatch(/^data:/);
    expect(saved.chat_mention).toMatch(/^data:/);
    expect(getPreferencesSnapshot().soundTheme).toBe('Custom');
    expect(screen.getByRole('list', { name: 'SettingsSound.customSoundTheme.imported' })).toHaveTextContent('tap_card');
  });

  it('rejects an unknown sound name and saves nothing', async () => {
    await renderEditor();

    importFiles(wav('unknown.wav'));

    expect(await screen.findByRole('alert')).toHaveTextContent('SettingsSound.customSoundTheme.error.name');
    expect(getPreferencesSnapshot().customSoundTheme).toEqual({});
    expect(getPreferencesSnapshot().soundTheme).toBe('Default');
  });

  it('rejects a file that is not a .wav', async () => {
    await renderEditor();

    importFiles(new File([new Uint8Array([1])], 'tap_card.mp3', { type: 'audio/mpeg' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('SettingsSound.customSoundTheme.error.type');
    expect(getPreferencesSnapshot().customSoundTheme).toEqual({});
  });

  it('rejects a file larger than 1 MB', async () => {
    await renderEditor();

    importFiles(wav('tap_card.wav', new Uint8Array(2 * 1024 * 1024)));

    expect(await screen.findByRole('alert')).toHaveTextContent('SettingsSound.customSoundTheme.error.size');
    expect(getPreferencesSnapshot().customSoundTheme).toEqual({});
  });

  it('removes one imported sound, keeping the rest', async () => {
    await renderEditor();
    importFiles(wav('tap_card.wav'), wav('chat_mention.wav'));
    await waitFor(() => expect(importedNames()).toEqual(['chat_mention', 'tap_card']));

    await act(async () => {
      fireEvent.click(screen.getAllByRole('button', { name: /SettingsSound\.customSoundTheme\.remove/ })[0]);
    });

    await waitFor(() => expect(importedNames()).toEqual(['tap_card']));
    expect(getPreferencesSnapshot().soundTheme).toBe('Custom');
  });

  it('clears every sound and returns to the Default theme', async () => {
    await renderEditor();
    importFiles(wav('tap_card.wav'), wav('chat_mention.wav'));
    await waitFor(() => expect(importedNames()).toEqual(['chat_mention', 'tap_card']));

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'SettingsSound.customSoundTheme.clearAll' }));
    });

    expect(getPreferencesSnapshot().customSoundTheme).toEqual({});
    expect(getPreferencesSnapshot().soundTheme).toBe('Default');
    expect(screen.getByText('SettingsSound.customSoundTheme.empty')).toBeInTheDocument();
  });

  it('returns to the Default theme when the last sound is removed', async () => {
    await renderEditor();
    importFiles(wav('tap_card.wav'));
    await waitFor(() => expect(importedNames()).toEqual(['tap_card']));

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /SettingsSound\.customSoundTheme\.remove/ }));
    });

    await waitFor(() => expect(getPreferencesSnapshot().customSoundTheme).toEqual({}));
    expect(getPreferencesSnapshot().soundTheme).toBe('Default');
  });
});
