import { headerPixels } from './imageHeader';

const bytes = (...parts: (number[] | string)[]) =>
  new Uint8Array(parts.flatMap((part) => (typeof part === 'string' ? Array.from(part, (c) => c.charCodeAt(0)) : part))).buffer;

const PNG_START = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

describe('headerPixels', () => {
  it('reads a PNG', () => {
    expect(headerPixels(bytes(PNG_START, [0, 0, 0, 13], 'IHDR', [0, 0, 0x4e, 0x20, 0, 0, 0x27, 0x10]))).toBe(20_000 * 10_000);
  });

  it('reads a JPEG past its other segments', () => {
    const exif = [0xff, 0xe1, 0, 4, 1, 2];
    const tables = [0xff, 0xc4, 0, 3, 9];
    expect(headerPixels(bytes([0xff, 0xd8], exif, tables, [0xff, 0xff, 0xc2, 0, 17, 8, 0x04, 0x10, 0x02, 0xe9]))).toBe(745 * 1040);
  });

  it('reads the three kinds of WebP', () => {
    const riff = (chunk: string, rest: number[]) => bytes('RIFF', [0, 0, 0, 0], 'WEBP', chunk, [0, 0, 0, 0], rest);
    expect(headerPixels(riff('VP8X', [0, 0, 0, 0, 0xe8, 2, 0, 0x0f, 4, 0]))).toBe(745 * 1040);
    expect(headerPixels(riff('VP8 ', [0, 0, 0, 0x9d, 1, 0x2a, 0xe9, 2, 0x10, 4]))).toBe(745 * 1040);
    const bits = 744 + 1039 * 0x4000;
    expect(headerPixels(riff('VP8L', [0x2f, bits & 255, (bits >> 8) & 255, (bits >> 16) & 255, (bits >> 24) & 255]))).toBe(745 * 1040);
  });

  it('says nothing about other or cut off files', () => {
    expect(headerPixels(bytes('GIF89a, and more'))).toBeNull();
    expect(headerPixels(bytes(PNG_START))).toBeNull();
    expect(headerPixels(bytes([0xff, 0xd8, 0xff, 0xe1, 0xff, 0xff]))).toBeNull();
    expect(headerPixels(bytes([]))).toBeNull();
  });
});
