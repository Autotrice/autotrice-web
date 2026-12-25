import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { vi } from 'vitest';

const hoisted = vi.hoisted(() => ({
  prepareIconFromFile: vi.fn(),
  actualPrepareIconFromFile: undefined as unknown as typeof import('@app/services')['prepareIconFromFile'],
}));

vi.mock('@app/services', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@app/services')>();
  hoisted.actualPrepareIconFromFile = actual.prepareIconFromFile;
  return {
    ...actual,
    prepareIconFromFile: hoisted.prepareIconFromFile,
  };
});

import { ICON_MAX_INPUT_FILE_BYTES } from '@app/services';

import IconPicker from './IconPicker';

const renderPicker = (props: Partial<Parameters<typeof IconPicker>[0]> = {}) => {
  const onPickFile = vi.fn();
  const onApplyUrl = vi.fn();
  const onReset = vi.fn();
  render(
    <IconPicker
      previewSrc=""
      canReset={false}
      onPickFile={onPickFile}
      onApplyUrl={onApplyUrl}
      onReset={onReset}
      {...props}
    />,
  );
  return { onPickFile, onApplyUrl, onReset };
};

const fileInput = () => screen.getByLabelText('IconPicker.uploadInputLabel') as HTMLInputElement;
const urlInput = () => screen.getByRole('textbox', { name: 'IconPicker.urlLabel' });

describe('IconPicker', () => {
  beforeEach(() => {
    hoisted.prepareIconFromFile.mockReset();
    hoisted.prepareIconFromFile.mockImplementation(async () => ({
      ok: true,
      dataUrl: 'data:image/png;base64,AA==',
      pngBytes: new Uint8Array([1]),
    }));
  });

  it('previews the browser tab under the app name', () => {
    renderPicker();
    expect(screen.getByText('Autotrice')).toBeInTheDocument();
  });

  it('shows the matching error for a wrong file type or size and never calls onPickFile', async () => {
    hoisted.prepareIconFromFile.mockImplementation(hoisted.actualPrepareIconFromFile);
    const { onPickFile } = renderPicker();

    fireEvent.change(fileInput(), { target: { files: [new File(['hello'], 'notes.txt', { type: 'text/plain' })] } });
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('IconPicker.error.type'));

    const big = new File([new Uint8Array([1])], 'big.png', { type: 'image/png' });
    Object.defineProperty(big, 'size', { value: ICON_MAX_INPUT_FILE_BYTES + 1 });
    fireEvent.change(fileInput(), { target: { files: [big] } });
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('IconPicker.error.size'));

    expect(onPickFile).not.toHaveBeenCalled();
  });

  it('never calls onApplyUrl for an invalid URL', () => {
    const { onApplyUrl } = renderPicker();

    fireEvent.change(urlInput(), { target: { value: 'javascript:alert(1)' } });
    fireEvent.click(screen.getByRole('button', { name: 'IconPicker.applyUrl' }));

    expect(screen.getByRole('alert')).toHaveTextContent('IconPicker.error.invalidUrl');
    expect(onApplyUrl).not.toHaveBeenCalled();
  });

  it('calls onApplyUrl once with the normalized URL and clears the field on success', async () => {
    const { onApplyUrl } = renderPicker();

    fireEvent.change(urlInput(), { target: { value: '  https://example.com/custom.png  ' } });
    fireEvent.click(screen.getByRole('button', { name: 'IconPicker.applyUrl' }));

    await waitFor(() => expect(onApplyUrl).toHaveBeenCalledTimes(1));
    expect(onApplyUrl).toHaveBeenCalledWith('https://example.com/custom.png');
    await waitFor(() => expect(urlInput()).toHaveValue(''));
  });

  it('keeps the typed URL when onApplyUrl reports failure so it can be retried', async () => {
    const onApplyUrl = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    renderPicker({ onApplyUrl });

    fireEvent.change(urlInput(), { target: { value: 'https://example.com/custom.png' } });
    fireEvent.click(screen.getByRole('button', { name: 'IconPicker.applyUrl' }));

    await waitFor(() => expect(onApplyUrl).toHaveBeenCalledTimes(1));
    expect(urlInput()).toHaveValue('https://example.com/custom.png');

    fireEvent.click(screen.getByRole('button', { name: 'IconPicker.applyUrl' }));
    await waitFor(() => expect(onApplyUrl).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(urlInput()).toHaveValue(''));
  });

  it('keeps the typed URL when onApplyUrl rejects', async () => {
    renderPicker({ onApplyUrl: vi.fn().mockRejectedValue(new Error('transport')) });

    fireEvent.change(urlInput(), { target: { value: 'https://example.com/custom.png' } });
    fireEvent.click(screen.getByRole('button', { name: 'IconPicker.applyUrl' }));

    await waitFor(() => expect(urlInput()).toHaveValue('https://example.com/custom.png'));
  });

  it('prepares uploaded image files and invokes onPickFile or Reset', async () => {
    const pngBytes = new Uint8Array([0x89, 0x50]);
    hoisted.prepareIconFromFile.mockResolvedValueOnce({
      ok: true,
      dataUrl: 'data:image/png;base64,iVA=',
      pngBytes,
    });
    const { onPickFile, onReset } = renderPicker({ previewSrc: 'https://example.com/active.png', canReset: true });

    const file = new File([pngBytes], 'icon.png', { type: 'image/png' });
    fireEvent.change(fileInput(), { target: { files: [file] } });

    await waitFor(() => {
      expect(onPickFile).toHaveBeenCalledWith({ dataUrl: 'data:image/png;base64,iVA=', pngBytes });
    });

    fireEvent.click(screen.getByRole('button', { name: 'IconPicker.resetDefault' }));
    expect(onReset).toHaveBeenCalledTimes(1);
  });
});
