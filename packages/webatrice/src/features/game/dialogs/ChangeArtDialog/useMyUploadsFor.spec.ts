import { uploadMatchesCard } from './useMyUploadsFor';

describe('uploadMatchesCard', () => {
  it('ignores case and spacing', () => {
    expect(uploadMatchesCard(' sol  ring ', 'Sol Ring')).toBe(true);
    expect(uploadMatchesCard('Sol Ring proxy', 'Sol Ring')).toBe(false);
  });

  it('matches a split or double-faced card by its full or front name', () => {
    expect(uploadMatchesCard('Fire // Ice', 'Fire // Ice')).toBe(true);
    expect(uploadMatchesCard('fire', 'Fire // Ice')).toBe(true);
    expect(uploadMatchesCard('ice', 'Fire // Ice')).toBe(false);
  });
});
