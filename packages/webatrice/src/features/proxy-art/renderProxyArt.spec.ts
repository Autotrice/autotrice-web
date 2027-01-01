import { FILL_CROP } from './cardCrop';
import { renderProxyArt } from './renderProxyArt';

const MB = 1024 * 1024;

describe('renderProxyArt', () => {
  const close = vi.fn();
  const drawImage = vi.fn();
  const sizes: [number, number][] = [];
  let answers: (Blob | null)[];
  const qualities: (number | undefined)[] = [];

  const jpeg = (bytes: number) => {
    const blob = new Blob(['x'], { type: 'image/jpeg' });
    Object.defineProperty(blob, 'size', { value: bytes });
    return blob;
  };

  beforeEach(() => {
    qualities.length = 0;
    sizes.length = 0;
    vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ width: 5960, height: 8320, close })));
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function getContext(this: HTMLCanvasElement) {
      sizes.push([this.width, this.height]);
      return { drawImage, fillRect: vi.fn(), setTransform: vi.fn() } as never;
    });
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done, _type, quality) => {
      qualities.push(quality);
      done(answers.shift() ?? null);
    });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('reduces a large picture in halves and frees the decoded one', async () => {
    const good = jpeg(MB);
    answers = [good];
    expect(await renderProxyArt(new Blob(['x']), FILL_CROP)).toBe(good);
    expect(sizes).toEqual([[2980, 4160], [1490, 2080], [745, 1040]]);
    expect(qualities).toEqual([0.95]);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('lowers the quality only while the result is over 2 MB', async () => {
    const good = jpeg(2 * MB);
    answers = [jpeg(2 * MB + 1), good];
    expect(await renderProxyArt(new Blob(['x']), FILL_CROP)).toBe(good);
    expect(qualities).toEqual([0.95, 0.9]);
  });

  it('rejects when the browser makes no JPEG, and still frees the picture', async () => {
    answers = [];
    await expect(renderProxyArt(new Blob(['x']), FILL_CROP)).rejects.toThrow();
    expect(close).toHaveBeenCalledTimes(1);
  });
});
