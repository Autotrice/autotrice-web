import {
  PLAYMAT_MAX_INPUT_FILE_BYTES,
  PLAYMAT_MAX_URL_LENGTH,
  preparePlaymatFromFile,
  preparePlaymatFromUrl,
  suggestPlaymatName,
  validatePlaymatUrl,
} from './playmatArtFile';

describe('playmatArtFile', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('validates http/https URLs and rejects invalid or overly long ones', () => {
    expect(validatePlaymatUrl('  https://example.com/mat.png  ')).toEqual({
      ok: true,
      url: 'https://example.com/mat.png',
    });
    expect(validatePlaymatUrl('ftp://example.com/mat.png')).toEqual({ ok: false, reason: 'invalid' });
    expect(validatePlaymatUrl('not a url')).toEqual({ ok: false, reason: 'invalid' });
    expect(validatePlaymatUrl(`https://example.com/${'a'.repeat(PLAYMAT_MAX_URL_LENGTH)}`)).toEqual({
      ok: false,
      reason: 'too-long',
    });
  });

  it('derives a readable default name from file names and URLs', () => {
    expect(suggestPlaymatName('sunset_lotus-landscape.png')).toBe('sunset lotus landscape');
    expect(suggestPlaymatName('https://cdn.example.com/mats/mountain_v2.webp?size=large')).toBe('mountain v2');
  });

  it('rejects non-image or oversized local files cleanly', async () => {
    const textFile = new File(['hello'], 'notes.txt', { type: 'text/plain' });
    await expect(preparePlaymatFromFile(textFile)).resolves.toEqual({ ok: false, reason: 'type' });

    const bigFile = new File([new Uint8Array([1])], 'big.png', { type: 'image/png' });
    Object.defineProperty(bigFile, 'size', { value: PLAYMAT_MAX_INPUT_FILE_BYTES + 1 });
    await expect(preparePlaymatFromFile(bigFile)).resolves.toEqual({ ok: false, reason: 'size' });
  });

  it('scales and encodes valid image files onto #0d1117 JPEG', async () => {
    const drawImage = vi.fn();
    const fillRect = vi.fn();
    const canvas = {
      width: 0,
      height: 0,
      getContext: () => ({ fillStyle: '', fillRect, drawImage }),
      toBlob: (cb: (blob: Blob | null) => void, type?: string) => {
        expect(type).toBe('image/jpeg');
        cb(new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], { type: 'image/jpeg' }));
      },
    };
    const origCreateElement = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation((tag: string) =>
      tag === 'canvas' ? (canvas as unknown as HTMLCanvasElement) : origCreateElement(tag),
    );
    const close = vi.fn();
    vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ width: 3840, height: 2160, close })));

    const file = new File([new Uint8Array([1, 2, 3])], 'wide.png', { type: 'image/png' });
    const res = await preparePlaymatFromFile(file);
    expect(canvas.width).toBe(1920);
    expect(canvas.height).toBe(1080);
    expect(fillRect).toHaveBeenCalledWith(0, 0, 1920, 1080);
    expect(drawImage).toHaveBeenCalled();
    expect(close).toHaveBeenCalled();
    expect(res).toMatchObject({ ok: true, jpegBytes: new Uint8Array([0xff, 0xd8, 0xff, 0xd9]) });
  });

  it('handles URL validation, CORS fetch failures, and successful URL normalization', async () => {
    await expect(preparePlaymatFromUrl('javascript:alert(1)')).resolves.toEqual({
      ok: false,
      reason: 'invalid-url',
    });

    vi.stubGlobal('fetch', vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    }));
    await expect(preparePlaymatFromUrl('https://example.com/mat.png')).resolves.toEqual({
      ok: false,
      reason: 'fetch-failed',
    });

    const canvas = {
      width: 0,
      height: 0,
      getContext: () => ({ fillStyle: '', fillRect: vi.fn(), drawImage: vi.fn() }),
      toBlob: (cb: (blob: Blob | null) => void) => cb(new Blob([new Uint8Array([0xff, 0xd8])], { type: 'image/jpeg' })),
    };
    const origCreateElement = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation((tag: string) =>
      tag === 'canvas' ? (canvas as unknown as HTMLCanvasElement) : origCreateElement(tag),
    );
    vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ width: 800, height: 450, close: vi.fn() })));
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      blob: async () => new Blob([new Uint8Array([1])], { type: 'image/png' }),
    })));

    const ok = await preparePlaymatFromUrl('https://example.com/mat.png');
    expect(ok).toMatchObject({ ok: true, jpegBytes: new Uint8Array([0xff, 0xd8]) });
  });
});
