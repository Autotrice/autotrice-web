import { createPictureKeys } from './pictureKeys';

const picture = (bytes: number[], name = 'a.png') => new File([new Uint8Array(bytes)], name, { type: 'image/png' });

describe.each([['with crypto.subtle', false], ['on plain http', true]])('createPictureKeys %s', (_, plainHttp) => {
  beforeEach(() => {
    if (plainHttp) {
      vi.stubGlobal('crypto', {});
    }
  });
  afterEach(() => vi.unstubAllGlobals());

  it('gives the same key to the same bytes only', async () => {
    const keyOf = createPictureKeys();
    const [first, renamed, sameSize, longer] = await Promise.all([
      keyOf(picture([1, 2, 3])), keyOf(picture([1, 2, 3], 'b.png')), keyOf(picture([1, 2, 4])), keyOf(picture([1, 2, 3, 4])),
    ]);
    expect(renamed).toBe(first);
    expect(new Set([first, sameSize, longer]).size).toBe(3);
  });
});
