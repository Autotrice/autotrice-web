import { DEFAULT_SOURCE_URL, readSiteLinkConfig, validateHttpsUrl } from './siteLinksConfig';

afterEach(() => {
  delete window.Cockatrice;
});

describe('validateHttpsUrl', () => {
  it.each([
    ['https://ko-fi.com/example', 'https://ko-fi.com/example'],
    ['  https://example.org  ', 'https://example.org/'],
  ])('accepts %s', (input, expected) => {
    expect(validateHttpsUrl(input)).toBe(expected);
  });

  const rejected = ['', '   ', 'http://example.org', 'javascript:alert(1)', 'data:text/html,x', '//example.org', 'not a url', 'https://'];
  it.each([...rejected, undefined, null, 42])('rejects %s', (input) => {
    expect(validateHttpsUrl(input)).toBeNull();
  });
});

describe('readSiteLinkConfig', () => {
  it('has no donate link and the default source when nothing is set', () => {
    expect(readSiteLinkConfig()).toEqual({ donateUrl: null, sourceUrl: DEFAULT_SOURCE_URL });
  });

  it('uses valid settings and ignores invalid ones', () => {
    window.Cockatrice = { env: { RR_DONATE_URL: 'https://ko-fi.com/x', RR_SOURCE_URL: 'http://insecure.example' } };
    expect(readSiteLinkConfig()).toEqual({ donateUrl: 'https://ko-fi.com/x', sourceUrl: DEFAULT_SOURCE_URL });
  });
});
