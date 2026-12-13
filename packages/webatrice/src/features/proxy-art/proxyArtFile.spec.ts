import { localRefusal, suggestCardName } from './proxyArtFile';

const ok = { type: 'image/png', bytes: 500_000, width: 745, height: 1040 };

describe('localRefusal', () => {
  it('accepts a 745x1040 PNG or JPEG under 2 MB', () => {
    expect(localRefusal(ok)).toBeNull();
    expect(localRefusal({ ...ok, type: 'image/jpeg' })).toBeNull();
  });

  it('refuses other types, big files, unreadable images and the wrong size, in that order', () => {
    expect(localRefusal({ ...ok, type: 'image/webp' })).toBe('type');
    expect(localRefusal({ ...ok, bytes: 2 * 1024 * 1024 + 1 })).toBe('size');
    expect(localRefusal({ ...ok, width: null, height: null })).toBe('unreadable');
    expect(localRefusal({ ...ok, width: 744 })).toBe('dimensions');
    expect(localRefusal({ ...ok, width: 1040, height: 745 })).toBe('dimensions');
  });
});

describe('suggestCardName', () => {
  it('turns a file name into a starting card name', () => {
    expect(suggestCardName('sol-ring_proxy.png')).toBe('sol ring proxy');
    expect(suggestCardName('Atraxa, Grand Unifier.jpeg')).toBe('Atraxa, Grand Unifier');
  });
});
