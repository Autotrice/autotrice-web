import type { ArtPackIndex } from '@app/services';

import { withProxyArt } from './useArtPacks';

const pack = (entries: [string, string][]): ArtPackIndex =>
  Object.assign(new Map(entries), { printingsByName: new Map([['sol ring', []]]) });

describe('withProxyArt', () => {
  it('returns the packs untouched when there is no proxy art', () => {
    const packs = pack([['a', 'pack-a.png']]);
    expect(withProxyArt(packs, new Map())).toBe(packs);
    expect(withProxyArt(undefined, new Map())).toBeUndefined();
  });

  it('adds proxy images to the packs, keeping their printings', () => {
    const merged = withProxyArt(pack([['a', 'pack-a.png']]), new Map([['proxy-x', 'blob:x']]));
    expect(merged?.get('a')).toBe('pack-a.png');
    expect(merged?.get('proxy-x')).toBe('blob:x');
    expect(merged?.printingsByName.has('sol ring')).toBe(true);
  });

  it('serves proxy images before the packs have loaded', () => {
    const merged = withProxyArt(undefined, new Map([['proxy-x', 'blob:x']]));
    expect(merged?.get('proxy-x')).toBe('blob:x');
    expect(merged?.printingsByName.size).toBe(0);
  });
});
