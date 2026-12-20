import { scheduleScryfallRequest } from '../../../services/scryfall/scheduler';

import {
  buildSetPool, commanderSetsFirst, draftableSets, fetchPrereleaseSets, fetchSetPool, PrereleaseDataError, prereleaseSets, poolSize,
  toSealedCard,
} from './setPool';

vi.mock('../../../services/scryfall/scheduler', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../../services/scryfall/scheduler')>(),
  scheduleScryfallRequest: vi.fn(),
}));

const request = vi.mocked(scheduleScryfallRequest);

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

function card(name: string, rarity: string, extra: Record<string, unknown> = {}) {
  return { id: `id-${name}`, name, set: 'dsk', collector_number: '1', rarity, type_line: 'Creature — Human', ...extra };
}

afterEach(() => request.mockReset());

describe('prereleaseSets', () => {
  const set = (code: string, set_type: string, released_at: string, extra: Record<string, unknown> = {}) => ({
    code, name: code.toUpperCase(), set_type, released_at, card_count: 100, ...extra,
  });

  it('keeps released paper expansion and core sets, newest first', () => {
    const list = prereleaseSets([
      set('m30', 'core', '2026-07-03'),
      set('tla', 'expansion', '2025-11-21'),
      set('fin', 'expansion', '2025-06-13'),
      set('tdm', 'expansion', '2025-04-11'),
      set('ydsk', 'alchemy', '2024-10-01'),
      set('dmu', 'expansion', '2022-09-09', { digital: true }),
      set('fut', 'expansion', '2099-01-01'),
      set('cmm', 'masters', '2023-08-04'),
      set('emp', 'expansion', '2023-01-01', { card_count: 0 }),
    ], '2026-12-10');
    expect(list.map((s) => s.code)).toEqual(['m30', 'tla', 'fin', 'tdm']);
  });
});

describe('draftableSets', () => {
  const set = (code: string, set_type: string, released_at: string, extra: Record<string, unknown> = {}) => ({
    code, name: code.toUpperCase(), set_type, released_at, card_count: 100, ...extra,
  });

  it('keeps paper draft products, including Commander and Mystery Booster sets, newest first', () => {
    const list = draftableSets([
      set('cmr', 'draft_innovation', '2020-11-20'),
      set('mb2', 'masters', '2024-08-02'),
      set('unf', 'funny', '2022-10-07'),
      set('ydsk', 'alchemy', '2024-10-01'),
      set('dmu', 'expansion', '2022-09-09', { digital: true }),
      set('fut', 'expansion', '2099-01-01'),
      set('emp', 'expansion', '2023-01-01', { card_count: 0 }),
      set('dsk', 'expansion', '2024-09-27'),
    ], '2026-12-10');
    expect(list.map((s) => s.code)).toEqual(['dsk', 'mb2', 'unf', 'cmr']);
  });
});

describe('commanderSetsFirst', () => {
  it('puts Commander products first and keeps the order within each group', () => {
    const sets = [
      { code: 'tla', name: 'Avatar', releasedAt: '2025-11-21' },
      { code: 'dsk', name: 'Duskmourn', releasedAt: '2024-09-27' },
      { code: 'cmm', name: 'Commander Masters', releasedAt: '2023-08-04' },
      { code: 'clb', name: 'Baldur\'s Gate', releasedAt: '2022-06-10' },
    ];
    expect(commanderSetsFirst(sets).map((s) => s.code)).toEqual(['cmm', 'clb', 'tla', 'dsk']);
  });
});

describe('fetchPrereleaseSets', () => {
  it('reads Scryfall /sets', async () => {
    const tla = { code: 'tla', name: 'Avatar', set_type: 'expansion', released_at: '2025-11-21', card_count: 1 };
    request.mockResolvedValueOnce(json({ data: [tla] }));
    await expect(fetchPrereleaseSets(undefined, '2026-01-01'))
      .resolves.toEqual([{ code: 'tla', name: 'Avatar', releasedAt: '2025-11-21' }]);
    expect(request).toHaveBeenCalledWith('https://api.scryfall.com/sets', { signal: undefined });
  });

  it('throws when Scryfall fails', async () => {
    request.mockResolvedValueOnce(json({}, 500));
    await expect(fetchPrereleaseSets()).rejects.toBeInstanceOf(PrereleaseDataError);
  });
});

describe('buildSetPool', () => {
  it('buckets by rarity, splits out basics and keeps rare or mythic promos', () => {
    const pool = buildSetPool([
      card('Grunt', 'common', { image_uris: { normal: 'n.jpg' } }),
      card('Captain', 'uncommon'),
      card('Lord', 'rare'),
      card('Dragon', 'mythic'),
      card('Timeshifted', 'special'),
      card('Forest', 'common', { type_line: 'Basic Land — Forest' }),
      card('Flip', 'common', { card_faces: [{ image_uris: { normal: 'face.jpg' } }] }),
      card('Weird', 'unknown'),
    ], [card('Promo Lord', 'rare', { set: 'pdsk' }), card('Promo Grunt', 'common', { set: 'pdsk' })]);
    expect(pool.common.map((c) => c.name)).toEqual(['Grunt', 'Flip']);
    expect(pool.common[0].imageUri).toBe('n.jpg');
    expect(pool.common[1].imageUri).toBe('face.jpg');
    expect(pool.uncommon.map((c) => c.name)).toEqual(['Captain']);
    expect(pool.rare.map((c) => c.name)).toEqual(['Lord', 'Timeshifted']);
    expect(pool.mythic.map((c) => c.name)).toEqual(['Dragon']);
    expect(pool.basics.map((c) => c.name)).toEqual(['Forest']);
    expect(pool.promos.map((c) => c.name)).toEqual(['Promo Lord']);
    expect(poolSize(pool)).toBe(6);
  });
});

describe('fetchSetPool', () => {
  it('pages the booster search and treats a promo 404 as no promos', async () => {
    request
      .mockResolvedValueOnce(json({ data: [card('A', 'common')], has_more: true, next_page: 'https://api.scryfall.com/next' }))
      .mockResolvedValueOnce(json({ data: [card('B', 'rare')], has_more: false }))
      .mockResolvedValueOnce(json({ object: 'error', code: 'not_found' }, 404));
    const pool = await fetchSetPool('DSK');
    expect(pool.common.map((c) => c.name)).toEqual(['A']);
    expect(pool.rare.map((c) => c.name)).toEqual(['B']);
    expect(pool.promos).toEqual([]);
    expect(decodeURIComponent(request.mock.calls[0][0])).toContain('q=e:dsk is:booster');
    expect(request.mock.calls[1][0]).toBe('https://api.scryfall.com/next');
    expect(decodeURIComponent(request.mock.calls[2][0])).toContain('q=e:pdsk is:prerelease');
  });

  it('falls back to the main set printings when Scryfall flags no booster cards', async () => {
    request
      .mockResolvedValueOnce(json({ object: 'error', code: 'not_found' }, 404))
      .mockResolvedValueOnce(json({ data: [card('A', 'common'), card('B', 'mythic')], has_more: false }))
      .mockResolvedValueOnce(json({ object: 'error', code: 'not_found' }, 404));
    const pool = await fetchSetPool('trk');
    expect(poolSize(pool)).toBe(2);
    expect(pool.mythic.map((c) => c.name)).toEqual(['B']);
    expect(decodeURIComponent(request.mock.calls[1][0])).toContain('q=e:trk -is:promo -is:boosterfun');
    expect(decodeURIComponent(request.mock.calls[2][0])).toContain('q=e:ptrk is:prerelease');
  });

  it('rejects with PrereleaseDataError on a server error', async () => {
    request.mockResolvedValueOnce(json({}, 503));
    await expect(fetchSetPool('dsk')).rejects.toBeInstanceOf(PrereleaseDataError);
  });
});

describe('toSealedCard foil finish', () => {
  const base = { id: 'x', name: 'Card', set: 'tst', collector_number: '1', rarity: 'rare' };

  it('keeps a special foil treatment for the card when it is opened foil', () => {
    expect(toSealedCard({ ...base, finishes: ['foil'], promo_types: ['surgefoil'] })?.foilFinish).toBe('surge');
  });

  it('leaves traditional foil implicit', () => {
    expect(toSealedCard({ ...base, finishes: ['nonfoil', 'foil'] })).not.toHaveProperty('foilFinish');
  });
});
