import {
  canAdjust, cardNameCandidates, localRefusal, matchCardName, readFileFacts, suggestCardName, type LocalRefusal,
} from './proxyArtFile';

const ok = { type: 'image/png', bytes: 500_000, pixels: 745 * 1040, width: 745, height: 1040 };

describe('localRefusal', () => {
  it('accepts a 745x1040 PNG or JPEG under 2 MB', () => {
    expect(localRefusal(ok)).toBeNull();
    expect(localRefusal({ ...ok, type: 'image/jpeg' })).toBeNull();
  });

  it('refuses what is too large to adjust, decoded or not', () => {
    expect(localRefusal({ ...ok, bytes: 50 * 1024 * 1024 + 1, width: null, height: null })).toBe('too-big');
    expect(localRefusal({ ...ok, pixels: 50_000_001, width: null, height: null })).toBe('too-big');
    expect(localRefusal({ ...ok, bytes: 50 * 1024 * 1024 })).toBe('size');
  });

  it('can adjust an image that is only the wrong size, too heavy or a WebP', () => {
    expect((['webp', 'size', 'dimensions'] as const).every(canAdjust)).toBe(true);
    expect([null, 'type', 'unreadable', 'too-big'].some((refusal) => canAdjust(refusal as LocalRefusal | null))).toBe(false);
  });

  it('refuses other types, big files, unreadable images and the wrong size, in that order', () => {
    expect(localRefusal({ ...ok, type: 'image/gif' })).toBe('type');
    expect(localRefusal({ ...ok, type: 'image/webp' })).toBe('webp');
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

describe('readFileFacts', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('does not decode a file that is refused anyway', async () => {
    const decode = vi.fn(() => Promise.resolve({ width: 745, height: 1040, close: vi.fn() }));
    vi.stubGlobal('createImageBitmap', decode);
    await readFileFacts(new File(['x'], 'a.gif', { type: 'image/gif' }));
    const hugePng = new Uint8Array(24);
    hugePng.set([0x89, 0x50, 0x4e, 0x47]);
    hugePng.set([0, 1, 0, 0, 0, 1, 0, 0], 16);
    const huge = await readFileFacts(new File([hugePng], 'huge.png', { type: 'image/png' }));
    expect(localRefusal(huge)).toBe('too-big');
    expect(decode).not.toHaveBeenCalled();
    expect(await readFileFacts(new File(['x'], 'a.png', { type: 'image/png' }))).toMatchObject({ width: 745, height: 1040 });
  });
});

describe('matchCardName', () => {
  const CARDS = [
    'Sol Ring', 'Fire // Ice', 'Lim-Dûl\'s Vault', '1996 World Champion', 'Copy Artifact',
    'Erase (Not the Urza\'s Legacy One)',
  ];
  const lookup = vi.fn(async (name: string) => {
    const card = CARDS.find((each) => each.toLowerCase() === name.toLowerCase());
    return card ? { status: 'found' as const, name: card } : { status: 'missing' as const };
  });

  it.each([
    ['sol-ring.png', 'Sol Ring'],
    ['sol_ring_proxy.png', 'Sol Ring'],
    ['Sol Ring (1).jpg', 'Sol Ring'],
    ['Sol Ring [C21] {263}.png', 'Sol Ring'],
    ['001 - Sol Ring - front.png', 'Sol Ring'],
    ['12_sol_ring_copy 2.png', 'Sol Ring'],
    ['Sol Ring - Copy (3).png', 'Sol Ring'],
    ['Fire - Ice.png', 'Fire // Ice'],
    ['lim-dûl\'s vault.png', 'Lim-Dûl\'s Vault'],
    ['1996 World Champion.png', '1996 World Champion'],
    ['Copy Artifact.png', 'Copy Artifact'],
    ['Erase (Not the Urza\'s Legacy One).png', 'Erase (Not the Urza\'s Legacy One)'],
  ])('takes %s as %s', async (file, name) => {
    expect(await matchCardName(file, lookup)).toEqual({ name, verdict: 'found' });
  });

  it('keeps the plain suggestion when nothing matches', async () => {
    expect(await matchCardName('03-my_own_card (1).png', lookup)).toEqual({ name: '03 my own card (1)', verdict: 'missing' });
  });

  it('gives no verdict and asks no further without card data', async () => {
    const none = vi.fn(async () => ({ status: 'unknown' as const }));
    expect(await matchCardName('sol-ring (1).png', none)).toEqual({ name: 'sol ring (1)', verdict: 'unknown' });
    expect(none).toHaveBeenCalledTimes(1);
  });

  it('tries the least changed name first', () => {
    expect(cardNameCandidates('7 sol-ring proxy.png')[0]).toBe('7 sol ring proxy');
  });
});
