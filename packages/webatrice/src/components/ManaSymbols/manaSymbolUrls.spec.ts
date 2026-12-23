import { getManaSymbolUrl } from './manaSymbolUrls';

describe('getManaSymbolUrl', () => {
  const codes = [
    'W', 'U', 'B', 'R', 'G', 'C', 'S', 'T', 'Q', 'X', 'Y', 'Z', '0', '2', '10', '20',
    'W/U', 'G/W', '2/W', '2/G', 'C/W', 'C/G', 'W/P', 'W/U/P', 'G/U/P',
  ];

  it.each(codes)('has a bundled picture for {%s}', (code) => {
    expect(getManaSymbolUrl(`{${code}}`)).toMatch(/^data:image\/svg\+xml/);
  });

  it('accepts bare codes and ignores case', () => {
    expect(getManaSymbolUrl('W')).toBe(getManaSymbolUrl('{W}'));
    expect(getManaSymbolUrl('{w/u}')).toBe(getManaSymbolUrl('{W/U}'));
  });

  it('gives each code its own picture', () => {
    const urls = new Set(codes.map((code) => getManaSymbolUrl(`{${code}}`)));
    expect(urls.size).toBe(codes.length);
  });

  it('accepts hybrid colours in either order', () => {
    expect(getManaSymbolUrl('{U/W}')).toBe(getManaSymbolUrl('{W/U}'));
    expect(getManaSymbolUrl('{U/W/P}')).toBe(getManaSymbolUrl('{W/U/P}'));
  });

  it('has no picture for codes that are not mana symbols we draw', () => {
    expect(getManaSymbolUrl('{E}')).toBeNull();
    expect(getManaSymbolUrl('{CHAOS}')).toBeNull();
    expect(getManaSymbolUrl('{100}')).toBeNull();
    expect(getManaSymbolUrl('{2/2}')).toBeNull();
    expect(getManaSymbolUrl('')).toBeNull();
  });
});
