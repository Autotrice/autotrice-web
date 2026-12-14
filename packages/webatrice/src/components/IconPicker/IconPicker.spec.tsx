import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { vi } from 'vitest';

const hoisted = vi.hoisted(() => ({
  prepareIconFromFile: vi.fn(),
}));

vi.mock('@app/services', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@app/services')>()),
  prepareIconFromFile: hoisted.prepareIconFromFile,
}));

import IconPicker from './IconPicker';

describe('IconPicker', () => {
  beforeEach(() => {
    hoisted.prepareIconFromFile.mockReset();
  });

  it('validates image URLs and calls onApplyUrl for valid http/https URLs', async () => {
    const onApplyUrl = vi.fn();
    render(
      <IconPicker
        previewSrc=""
        canReset={false}
        onPickFile={vi.fn()}
        onApplyUrl={onApplyUrl}
        onReset={vi.fn()}
      />,
    );

    const input = screen.getByRole('textbox', { name: 'IconPicker.urlLabel' });
    fireEvent.change(input, { target: { value: 'javascript:alert(1)' } });
    fireEvent.click(screen.getByRole('button', { name: 'IconPicker.applyUrl' }));

    expect(screen.getByRole('alert')).toHaveTextContent('IconPicker.error.invalidUrl');
    expect(onApplyUrl).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: 'https://example.com/custom.png' } });
    fireEvent.click(screen.getByRole('button', { name: 'IconPicker.applyUrl' }));

    await waitFor(() => {
      expect(onApplyUrl).toHaveBeenCalledWith('https://example.com/custom.png');
    });
  });

  it('prepares uploaded image files and invokes onPickFile or Reset', async () => {
    const pngBytes = new Uint8Array([0x89, 0x50]);
    hoisted.prepareIconFromFile.mockResolvedValueOnce({
      ok: true,
      dataUrl: 'data:image/png;base64,iVA=',
      pngBytes,
    });
    const onPickFile = vi.fn();
    const onReset = vi.fn();

    render(
      <IconPicker
        previewSrc="https://example.com/active.png"
        canReset
        onPickFile={onPickFile}
        onApplyUrl={vi.fn()}
        onReset={onReset}
      />,
    );

    const fileInput = screen.getByLabelText('IconPicker.uploadInputLabel') as HTMLInputElement;
    const file = new File([pngBytes], 'icon.png', { type: 'image/png' });
    fireEvent.change(fileInput, { target: { files: [file] } });

    await waitFor(() => {
      expect(onPickFile).toHaveBeenCalledWith({ dataUrl: 'data:image/png;base64,iVA=', pngBytes });
    });

    fireEvent.click(screen.getByRole('button', { name: 'IconPicker.resetDefault' }));
    expect(onReset).toHaveBeenCalledTimes(1);
  });
});
