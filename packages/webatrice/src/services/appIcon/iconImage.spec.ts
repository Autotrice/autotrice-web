import { vi } from 'vitest';

import {
  ICON_MAX_INPUT_FILE_BYTES,
  ICON_MAX_URL_LENGTH,
  pngBytesToDataUrl,
  prepareIconFromFile,
  SERVER_ICON_MAX_BYTES,
  tryFetchUrlAsPngBytes,
  validateIconUrl,
} from './iconImage';

describe('validateIconUrl', () => {
  it('accepts trimmed http and https URLs', () => {
    expect(validateIconUrl('  https://example.com/icon.png  ')).toEqual({
      ok: true,
      url: 'https://example.com/icon.png',
    });
    expect(validateIconUrl('http://cdn.example.org/a/b.webp')).toEqual({
      ok: true,
      url: 'http://cdn.example.org/a/b.webp',
    });
  });

  it('rejects empty, non-http(s), unsafe, and oversized URLs', () => {
    expect(validateIconUrl('')).toEqual({ ok: false, reason: 'invalid' });
    expect(validateIconUrl('javascript:alert(1)')).toEqual({ ok: false, reason: 'invalid' });
    expect(validateIconUrl('data:image/png;base64,AA==')).toEqual({ ok: false, reason: 'invalid' });
    expect(validateIconUrl('https://example.com/<bad>')).toEqual({ ok: false, reason: 'invalid' });
    expect(validateIconUrl(`https://example.com/${'a'.repeat(ICON_MAX_URL_LENGTH)}`)).toEqual({
      ok: false,
      reason: 'too-long',
    });
  });
});

describe('pngBytesToDataUrl', () => {
  it('encodes binary bytes as a PNG data URL', () => {
    expect(pngBytesToDataUrl(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBe('data:image/png;base64,iVBORw==');
  });
});

describe('prepareIconFromFile', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('rejects non-image files and oversized input files', async () => {
    const txt = new File(['hello'], 'notes.txt', { type: 'text/plain' });
    await expect(prepareIconFromFile(txt)).resolves.toEqual({ ok: false, reason: 'type' });

    const big = new File([new Uint8Array(4)], 'big.png', { type: 'image/png' });
    Object.defineProperty(big, 'size', { value: ICON_MAX_INPUT_FILE_BYTES + 1 });
    await expect(prepareIconFromFile(big)).resolves.toEqual({ ok: false, reason: 'size' });
  });

  it('scales down large images to at most 256x256 PNG and preserves smaller sizes', async () => {
    const close = vi.fn();
    vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue({ width: 512, height: 256, close }));

    const drawImage = vi.fn();
    const fakeCanvas = {
      width: 0,
      height: 0,
      getContext: () => ({ drawImage }),
      toBlob: (cb: BlobCallback) => cb(new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'image/png' })),
    } as unknown as HTMLCanvasElement;
    vi.spyOn(document, 'createElement').mockReturnValue(fakeCanvas);

    const file = new File([new Uint8Array([1])], 'logo.png', { type: 'image/png' });
    const result = await prepareIconFromFile(file);
    expect(result).toEqual({
      ok: true,
      dataUrl: 'data:image/png;base64,AQIDBA==',
      pngBytes: new Uint8Array([1, 2, 3, 4]),
    });
    expect(fakeCanvas.width).toBe(256);
    expect(fakeCanvas.height).toBe(128);
    expect(drawImage).toHaveBeenCalled();
    expect(close).toHaveBeenCalled();
  });

  it('rejects output PNGs larger than SERVER_ICON_MAX_BYTES', async () => {
    vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue({ width: 64, height: 64, close: vi.fn() }));
    const fakeCanvas = {
      width: 0,
      height: 0,
      getContext: () => ({ drawImage: vi.fn() }),
      toBlob: (cb: BlobCallback) => cb(new Blob([new Uint8Array(SERVER_ICON_MAX_BYTES + 1)], { type: 'image/png' })),
    } as unknown as HTMLCanvasElement;
    vi.spyOn(document, 'createElement').mockReturnValue(fakeCanvas);

    const file = new File([new Uint8Array([1])], 'huge.png', { type: 'image/png' });
    await expect(prepareIconFromFile(file)).resolves.toEqual({ ok: false, reason: 'size' });
  });
});

describe('tryFetchUrlAsPngBytes', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('returns null cleanly when fetch throws (such as CORS block)', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('CORS failed')));
    await expect(tryFetchUrlAsPngBytes('https://example.com/icon.png')).resolves.toBeNull();
  });
});
