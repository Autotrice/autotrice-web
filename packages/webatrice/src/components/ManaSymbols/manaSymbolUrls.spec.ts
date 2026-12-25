import { getManaSymbolAspect, getManaSymbolUrl } from './manaSymbolUrls';

describe('getManaSymbolUrl', () => {
  const codes = [
    'W', 'U', 'B', 'R', 'G', 'C', 'S', 'T', 'Q', 'X', 'Y', 'Z', '0', '2', '10', '20',
    '½', 'HW', 'HR', '100', '1000000', '∞',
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

  it('accepts the half and infinity signs bare and the half colours in lower case', () => {
    expect(getManaSymbolUrl('½')).toBe(getManaSymbolUrl('{½}'));
    expect(getManaSymbolUrl('{hw}')).toBe(getManaSymbolUrl('{HW}'));
    expect(getManaSymbolUrl('{HW}')).not.toBe(getManaSymbolUrl('{HR}'));
  });

  it('knows which symbols are wide, matching the SVG viewBox', () => {
    expect(getManaSymbolAspect('{W}')).toBe(1);
    expect(getManaSymbolAspect('{100}')).toBe(1);
    const url = getManaSymbolUrl('{1000000}') ?? '';
    const svg = url.includes(';base64,') ? atob(url.slice(url.indexOf(',') + 1)) : decodeURIComponent(url.slice(url.indexOf(',') + 1));
    const box = /viewBox=["']0 0 (\d+) (\d+)["']/.exec(svg);
    expect(box).not.toBeNull();
    expect(getManaSymbolAspect('{1000000}')).toBeCloseTo(Number(box?.[1]) / Number(box?.[2]), 5);
  });

  it('has no picture for codes that are not mana symbols we draw', () => {
    expect(getManaSymbolUrl('{E}')).toBeNull();
    expect(getManaSymbolUrl('{CHAOS}')).toBeNull();
    expect(getManaSymbolUrl('{101}')).toBeNull();
    expect(getManaSymbolUrl('{2/2}')).toBeNull();
    expect(getManaSymbolUrl('')).toBeNull();
  });
});
